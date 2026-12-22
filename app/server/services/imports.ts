/**
 * Staged pupil records import (Phase 9 staging, Phase 4 records).
 *
 * Lifecycle: `validated` → `committed` → `rolled_back`, or `failed` when a
 * commit stops part-way. Nothing is written until commit, and commit only
 * writes rows that were valid when staged and are still valid against the
 * database as it is then.
 *
 * One commit creates, per row: the pupil (entry type `returning`, so
 * one-off items are not charged again), their guardians and family when
 * they are new, the links between them, an enrolment in the chosen
 * session and term, and an issued "balance brought forward" bill for any
 * opening balance. Every id is recorded on the job before writing, so a
 * batch can be undone exactly while nothing else has touched it.
 */
import { and, asc, desc, eq, inArray, isNotNull, isNull, like, sql } from 'drizzle-orm'
import {
  academicSessions,
  assessmentScores,
  attendanceRecords,
  classes,
  examScores,
  families,
  financeApprovalRequests,
  importJobRows,
  importJobs,
  parents,
  payments,
  reportCards,
  studentEnrollments,
  studentInvoices,
  studentParents,
  students,
  terms,
  users,
} from '../../database/schema'
import type {
  ImportBatchSummary,
  ImportCreatedCounts,
  ImportErrorReport,
  ImportJob,
  ImportJobDetail,
  ImportJobRow,
  ImportJobStatus,
  ImportRowStatus,
  Paginated,
} from '../../shared/types'
import type { ImportJobCreate, ImportJobListQuery } from '../../shared/schemas'
import { smsConflict, smsFieldError, smsNotFound } from '../utils/http-errors'
import {
  chunkRows,
  runBatch,
  smsPaginate,
  type D1BatchItem,
  type SmsDb,
} from '../utils/pagination'
import { sha256Hex } from '../utils/documents/crypto'
import { utf8ToBytes } from '../utils/auth/encoding'
import { parseCsvRecords, CsvParseError, type CsvRecord } from '../utils/imports/csv'
import {
  PUPIL_IMPORT_MAX_BYTES,
  PUPIL_IMPORT_MAX_ROWS,
  checkPupilImportColumns,
  newlyInvalidRows,
  planPupilImport,
  type ExistingGuardian,
  type GuardianPayload,
  type PupilImportPayload,
  type PupilImportPlan,
  type PupilImportRowPlan,
} from '../utils/imports/pupil-import'
import { nextFamilyNumber } from './families'
import { REGISTERED_PUPIL_STATUSES } from '../../shared/utils/family-policy'
import { allocateAdmissionNumber, resolveCampusId } from './student-identifiers'
import {
  createInvoice,
  invoiceReversalStatements,
  issueInvoice,
  type FinanceActor,
} from './finance'

type JobRecord = typeof importJobs.$inferSelect
type RowRecord = typeof importJobRows.$inferSelect

/** What the job remembers in `result_json`. */
interface JobResult {
  ignoredColumns?: string[]
  summary?: ImportBatchSummary
  failure?: string | null
  created?: {
    familyIds: string[]
    parentIds: string[]
    /** Guardians already in the system who were given a new family. */
    linkedParentIds: string[]
    studentIds: string[]
    enrollmentIds: string[]
    invoiceIds: string[]
  }
}

const OPENING_BALANCE_DESCRIPTION = 'Balance brought forward (before the system)'

async function db(): Promise<SmsDb> {
  return (await import('../utils/db')).db
}

function parseJson<T>(value: string | null, fallback: T): T {
  if (!value) return fallback
  try {
    return JSON.parse(value) as T
  } catch {
    return fallback
  }
}

function today(): string {
  return new Date().toISOString().slice(0, 10)
}

function createdCounts(result: JobResult): ImportCreatedCounts | null {
  const c = result.created
  if (!c) return null
  return {
    pupils: c.studentIds.length,
    families: c.familyIds.length,
    guardians: c.parentIds.length,
    enrolments: c.enrollmentIds.length,
    openingBalances: c.invoiceIds.length,
  }
}

function toJob(
  row: JobRecord,
  names: { createdByName: string | null; sessionName: string | null; termName: string | null },
): ImportJob {
  const result = parseJson<JobResult>(row.resultJson ?? null, {})
  return {
    id: row.id,
    target: row.target,
    filename: row.filename,
    status: row.status as ImportJobStatus,
    sourceChecksum: row.sourceChecksum,
    totalRows: row.totalRows,
    validRows: row.validRows,
    errorRows: row.errorRows,
    committedRows: row.committedRows,
    createdById: row.createdById ?? null,
    createdByName: names.createdByName,
    note: row.note ?? null,
    sessionId: row.sessionId ?? null,
    sessionName: names.sessionName,
    termId: row.termId ?? null,
    termName: names.termName,
    summary: result.summary ?? null,
    ignoredColumns: result.ignoredColumns ?? [],
    created: createdCounts(result),
    failure: result.failure ?? null,
    committedAt: row.committedAt ?? null,
    rolledBackAt: row.rolledBackAt ?? null,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  }
}

function toRow(row: RowRecord): ImportJobRow {
  return {
    id: row.id,
    rowNumber: row.rowNumber,
    status: row.status as ImportRowStatus,
    raw: parseJson<Record<string, string>>(row.rawJson, {}),
    normalized: parseJson<Record<string, unknown> | null>(row.normalizedJson, null),
    errors: parseJson<string[]>(row.errorsJson, []),
    createdRecordId: row.createdRecordId ?? null,
  }
}

function invalidCsv(message: string) {
  return smsFieldError('csv', message)
}

/** D1 allows at most 100 statements per batch; keep a safety margin. */
async function runStatementBatches(client: SmsDb, statements: D1BatchItem[]): Promise<void> {
  for (const chunk of chunkRows(statements, 1, 90)) {
    await runBatch(client, chunk)
  }
}

function parseSource(csv: string): { headers: string[]; records: CsvRecord[] } {
  const byteLength = utf8ToBytes(csv).byteLength
  if (byteLength > PUPIL_IMPORT_MAX_BYTES) {
    throw invalidCsv(`The file is ${byteLength} bytes; the limit is ${PUPIL_IMPORT_MAX_BYTES}.`)
  }
  try {
    return parseCsvRecords(csv)
  } catch (error) {
    if (error instanceof CsvParseError) throw invalidCsv(error.message)
    throw error
  }
}

// ---------------------------------------------------------------------------
// What already exists
// ---------------------------------------------------------------------------

async function loadExistingAdmissionNumbers(
  client: SmsDb,
  admissionNumbers: string[],
): Promise<Set<string>> {
  const found = new Set<string>()
  const unique = [...new Set(admissionNumbers.map((n) => n.trim()).filter(Boolean))]
  for (const chunk of chunkRows(unique, 1)) {
    const rows = await client
      .select({ admissionNumber: students.admissionNumber })
      .from(students)
      .where(inArray(students.admissionNumber, chunk))
    for (const row of rows) found.add(row.admissionNumber)
  }
  return found
}

/**
 * Plans the file against the database as it is now. Guardians are loaded
 * whole: phones are stored in mixed formats, so they are matched after
 * normalising, and a school has a few hundred at most.
 */
async function planAgainstDatabase(client: SmsDb, records: CsvRecord[]): Promise<PupilImportPlan> {
  const [existingAdmissionNumbers, classRows, guardianRows, householdRows] = await Promise.all([
    loadExistingAdmissionNumbers(
      client,
      records.map((r) => r.values.admission_number ?? r.values.admission_no ?? r.values.adm_no ?? r.values.reg_no ?? ''),
    ),
    client
      .select({ id: classes.id, name: classes.name, slug: classes.slug })
      .from(classes)
      .where(eq(classes.isActive, true))
      .orderBy(asc(classes.sequence)),
    client
      .select({
        id: parents.id,
        firstName: parents.firstName,
        lastName: parents.lastName,
        phone: parents.phone,
        whatsappPhone: parents.whatsappPhone,
        email: parents.email,
        familyId: parents.familyId,
      })
      .from(parents)
      .where(isNull(parents.deletedAt)),
    // Registered pupils already in each household: decides whether a
    // household the file adds to is (or becomes) a family.
    client
      .select({ familyId: students.familyId, total: sql<number>`COUNT(*)` })
      .from(students)
      .where(
        and(
          isNotNull(students.familyId),
          isNull(students.deletedAt),
          inArray(students.status, [...REGISTERED_PUPIL_STATUSES]),
        ),
      )
      .groupBy(students.familyId),
  ])
  return planPupilImport(records, {
    existingAdmissionNumbers,
    classes: classRows,
    guardians: guardianRows as ExistingGuardian[],
    householdPupilCounts: new Map(
      householdRows.map((r) => [r.familyId as string, Number(r.total)]),
    ),
  })
}

interface Placement {
  sessionId: string | null
  termId: string | null
}

/** The chosen session and term, or the current ones. */
async function resolvePlacement(
  client: SmsDb,
  sessionId: string | undefined,
  termId: string | undefined,
): Promise<Placement> {
  let session = sessionId
  if (!session) {
    const [current] = await client
      .select({ id: academicSessions.id })
      .from(academicSessions)
      .where(eq(academicSessions.isCurrent, true))
      .limit(1)
    session = current?.id
  } else {
    const [found] = await client
      .select({ id: academicSessions.id })
      .from(academicSessions)
      .where(eq(academicSessions.id, session))
      .limit(1)
    if (!found) throw smsFieldError('sessionId', 'Session not found.')
  }
  if (!session) return { sessionId: null, termId: null }

  if (termId) {
    const [term] = await client
      .select({ id: terms.id, sessionId: terms.sessionId })
      .from(terms)
      .where(eq(terms.id, termId))
      .limit(1)
    if (!term) throw smsFieldError('termId', 'Term not found.')
    if (term.sessionId !== session) throw smsFieldError('termId', 'That term is not in the chosen session.')
    return { sessionId: session, termId }
  }
  const [current] = await client
    .select({ id: terms.id })
    .from(terms)
    .where(and(eq(terms.sessionId, session), eq(terms.isCurrent, true)))
    .limit(1)
  return { sessionId: session, termId: current?.id ?? null }
}

// ---------------------------------------------------------------------------
// Staging
// ---------------------------------------------------------------------------

function stagingValues(jobId: string, row: PupilImportRowPlan) {
  return {
    jobId,
    rowNumber: row.rowNumber,
    status: row.status,
    rawJson: JSON.stringify(row.raw),
    normalizedJson: row.normalized ? JSON.stringify(row.normalized) : null,
    errorsJson: row.errors.length > 0 ? JSON.stringify(row.errors) : null,
    createdAt: new Date().toISOString(),
  }
}

/**
 * Parses, validates and stages a batch. Structural problems return 422
 * with a `csv` field error and nothing is staged.
 */
export async function createImportJob(
  input: ImportJobCreate,
  actor: { userId: string | null },
): Promise<ImportJobDetail> {
  const parsed = parseSource(input.csv)
  const columns = checkPupilImportColumns(parsed.headers)
  if (columns.errors.length > 0) throw invalidCsv(columns.errors.join(' '))
  if (parsed.records.length === 0) throw invalidCsv('The file has a header but no data rows.')
  if (parsed.records.length > PUPIL_IMPORT_MAX_ROWS) {
    throw invalidCsv(
      `The file has ${parsed.records.length} rows; the limit is ${PUPIL_IMPORT_MAX_ROWS} per batch. Split it into smaller files.`,
    )
  }

  const client = await db()
  const placement = await resolvePlacement(client, input.sessionId, input.termId)
  const plan = await planAgainstDatabase(client, parsed.records)
  if (!placement.sessionId && (plan.summary.placed > 0 || plan.summary.withBalance > 0)) {
    throw smsFieldError(
      'sessionId',
      'Choose the session to place pupils in. No session is marked current yet.',
    )
  }

  const jobId = crypto.randomUUID()
  const now = new Date().toISOString()
  const result: JobResult = { ignoredColumns: columns.ignored, summary: plan.summary }
  await client.insert(importJobs).values({
    id: jobId,
    target: 'students',
    filename: input.filename,
    status: 'validated',
    sourceText: input.csv,
    sourceChecksum: await sha256Hex(utf8ToBytes(input.csv)),
    totalRows: plan.summary.total,
    validRows: plan.summary.valid,
    errorRows: plan.summary.errors,
    committedRows: 0,
    createdById: actor.userId,
    note: input.note ?? null,
    sessionId: placement.sessionId,
    termId: placement.termId,
    resultJson: JSON.stringify(result),
    createdAt: now,
    updatedAt: now,
  })

  // One row per statement: staged rows carry large JSON payloads.
  await runStatementBatches(
    client,
    plan.rows.map((row) => client.insert(importJobRows).values(stagingValues(jobId, row))),
  )
  return getImportJob(jobId)
}

async function fetchJobRecord(client: SmsDb, id: string) {
  const rows = await client
    .select({
      job: importJobs,
      createdByName: users.name,
      sessionName: academicSessions.name,
      termName: terms.name,
    })
    .from(importJobs)
    .leftJoin(users, eq(importJobs.createdById, users.id))
    .leftJoin(academicSessions, eq(importJobs.sessionId, academicSessions.id))
    .leftJoin(terms, eq(importJobs.termId, terms.id))
    .where(eq(importJobs.id, id))
    .limit(1)
  return rows[0] ?? null
}

function jobFrom(record: NonNullable<Awaited<ReturnType<typeof fetchJobRecord>>>): ImportJob {
  return toJob(record.job, {
    createdByName: record.createdByName ?? null,
    sessionName: record.sessionName ?? null,
    termName: record.termName ?? null,
  })
}

/** One batch with its full staging ledger (bounded by the 500-row cap). */
export async function getImportJob(id: string): Promise<ImportJobDetail> {
  const client = await db()
  const record = await fetchJobRecord(client, id)
  if (!record) throw smsNotFound('Import batch not found.')
  const rows = await client
    .select()
    .from(importJobRows)
    .where(eq(importJobRows.jobId, id))
    .orderBy(asc(importJobRows.rowNumber))
  return { ...jobFrom(record), rows: rows.map(toRow) }
}

export async function listImportJobs(query: ImportJobListQuery): Promise<Paginated<ImportJob>> {
  const client = await db()
  const where = query.status ? eq(importJobs.status, query.status) : undefined
  const page = await smsPaginate<JobRecord>(client, {
    table: importJobs,
    where,
    orderBy: desc(importJobs.createdAt),
    page: query.page,
    perPage: query.perPage,
  })
  const creatorIds = [...new Set(page.data.map((job) => job.createdById).filter(Boolean))] as string[]
  const names = new Map<string, string>()
  if (creatorIds.length > 0) {
    const creators = await client
      .select({ id: users.id, name: users.name })
      .from(users)
      .where(inArray(users.id, creatorIds))
    for (const creator of creators) names.set(creator.id, creator.name)
  }
  return {
    ...page,
    data: page.data.map((job) =>
      toJob(job, {
        createdByName: job.createdById ? names.get(job.createdById) ?? null : null,
        sessionName: null,
        termName: null,
      }),
    ),
  }
}

/** Error-report payload used by the JSON/CSV/XLSX export route. */
export async function getImportErrorReport(id: string): Promise<ImportErrorReport> {
  const detail = await getImportJob(id)
  return {
    jobId: detail.id,
    filename: detail.filename,
    status: detail.status,
    totalRows: detail.totalRows,
    validRows: detail.validRows,
    errorRows: detail.errorRows,
    errors: detail.rows
      .filter((row) => row.errors.length > 0)
      .map((row) => ({ rowNumber: row.rowNumber, errors: row.errors, raw: row.raw })),
  }
}

// ---------------------------------------------------------------------------
// Commit
// ---------------------------------------------------------------------------

/** One person who may appear on several rows; their details merged. */
interface GuardianPlan {
  id: string
  isNew: boolean
  /** Family to give an existing guardian who has none yet. */
  linkFamily: boolean
  familyId: string | null
  payload: GuardianPayload
}

function mergeGuardian(into: GuardianPayload, from: GuardianPayload): void {
  into.existingParentId ??= from.existingParentId
  into.existingFamilyId ??= from.existingFamilyId
  into.phone ??= from.phone
  into.whatsappPhone ??= from.whatsappPhone
  into.email ??= from.email
  into.title ??= from.title
  into.occupation ??= from.occupation
}

/** Does the batch need finance permissions to commit? */
export async function importNeedsBilling(id: string): Promise<boolean> {
  const client = await db()
  const record = await fetchJobRecord(client, id)
  if (!record) throw smsNotFound('Import batch not found.')
  return (parseJson<JobResult>(record.job.resultJson ?? null, {}).summary?.withBalance ?? 0) > 0
}

/**
 * Writes every row still valid. A row that has broken since staging (an
 * admission number or phone taken meanwhile) blocks the commit and is
 * marked, so the operator reviews it instead of the system guessing.
 */
export async function commitImportJob(
  id: string,
  actor: { userId: string | null; finance: FinanceActor | null },
): Promise<ImportJobDetail> {
  const client = await db()
  const record = await fetchJobRecord(client, id)
  if (!record) throw smsNotFound('Import batch not found.')
  const job = record.job
  if (job.status === 'committed') throw smsConflict('This batch is already committed.')
  if (job.status !== 'validated') throw smsConflict(`A ${job.status} batch cannot be committed.`)

  const staged = await client
    .select()
    .from(importJobRows)
    .where(eq(importJobRows.jobId, id))
    .orderBy(asc(importJobRows.rowNumber))
  const stagedValid = new Set(staged.filter((r) => r.status === 'valid').map((r) => r.rowNumber))
  if (stagedValid.size === 0) throw smsConflict('This batch has no valid rows to commit.')

  // Plan again from the stored file against today's database.
  const fresh = await planAgainstDatabase(client, parseSource(job.sourceText).records)
  const broken = newlyInvalidRows(stagedValid, fresh)
  const now = new Date().toISOString()
  if (broken.length > 0) {
    const byNumber = new Map(staged.map((r) => [r.rowNumber, r]))
    await runStatementBatches(client, [
      ...broken.map((row) =>
        client
          .update(importJobRows)
          .set({ status: 'error', normalizedJson: null, errorsJson: JSON.stringify(row.errors) })
          .where(eq(importJobRows.id, byNumber.get(row.rowNumber)!.id)),
      ),
      client
        .update(importJobs)
        .set({
          validRows: job.validRows - broken.length,
          errorRows: job.errorRows + broken.length,
          updatedAt: now,
        })
        .where(eq(importJobs.id, id)),
    ])
    throw smsConflict(
      `Commit stopped: ${broken.length} row(s) changed since you checked the file (for example an admission number or phone now in use). They are marked; review them and commit again.`,
    )
  }

  const rows = fresh.rows.filter((r) => r.status === 'valid' && stagedValid.has(r.rowNumber))
  const pupils = rows.map((r) => r.normalized!)
  if (pupils.some((p) => p.openingBalanceKobo > 0) && !actor.finance) {
    throw smsConflict('This batch has opening balances; committing it needs permission to create and issue bills.')
  }
  if (!job.sessionId && pupils.some((p) => p.classId || p.openingBalanceKobo > 0)) {
    throw smsConflict('This batch has no session to place pupils in. Stage the file again and choose a session.')
  }

  const campusId = await resolveCampusId(client)
  const statements: D1BatchItem[] = []
  const created: NonNullable<JobResult['created']> = {
    familyIds: [],
    parentIds: [],
    linkedParentIds: [],
    studentIds: [],
    enrollmentIds: [],
    invoiceIds: [],
  }

  // Families: one per group; a group may already have one.
  const familyByGroup = new Map<string, string>()
  const [lastFamily] = await client
    .select({ familyNumber: families.familyNumber })
    .from(families)
    .where(like(families.familyNumber, 'FAM-%'))
    .orderBy(desc(sql`CAST(substr(${families.familyNumber}, 5) AS INTEGER)`))
    .limit(1)
  let familyNumber = lastFamily?.familyNumber ?? null
  for (const p of pupils) {
    if (!p.familyGroup || familyByGroup.has(p.familyGroup)) continue
    if (p.existingFamilyId) {
      familyByGroup.set(p.familyGroup, p.existingFamilyId)
      continue
    }
    const familyId = crypto.randomUUID()
    familyNumber = nextFamilyNumber(familyNumber)
    familyByGroup.set(p.familyGroup, familyId)
    created.familyIds.push(familyId)
    statements.push(
      client.insert(families).values({
        id: familyId,
        familyNumber,
        name: p.familyName ?? 'Family',
        address: p.address,
        createdAt: now,
        updatedAt: now,
      }),
    )
  }

  // Guardians: one record per person across all their children.
  const guardians = new Map<string, GuardianPlan>()
  for (const p of pupils) {
    const familyId = p.familyGroup ? familyByGroup.get(p.familyGroup) ?? null : null
    for (const g of p.guardians) {
      const known = guardians.get(g.key)
      if (known) {
        mergeGuardian(known.payload, g)
        continue
      }
      guardians.set(g.key, { id: '', isNew: false, linkFamily: false, familyId, payload: { ...g } })
    }
  }
  for (const plan of guardians.values()) {
    const g = plan.payload
    if (g.existingParentId) {
      plan.id = g.existingParentId
      if (!g.existingFamilyId && plan.familyId) {
        plan.linkFamily = true
        created.linkedParentIds.push(plan.id)
        statements.push(
          client
            .update(parents)
            .set({ familyId: plan.familyId, updatedAt: now })
            .where(and(eq(parents.id, plan.id), isNull(parents.familyId))),
        )
      }
      continue
    }
    plan.id = crypto.randomUUID()
    plan.isNew = true
    created.parentIds.push(plan.id)
    statements.push(
      client.insert(parents).values({
        id: plan.id,
        campusId,
        title: g.title,
        firstName: g.firstName,
        lastName: g.lastName,
        phone: g.phone,
        whatsappPhone: g.whatsappPhone,
        email: g.email,
        occupation: g.occupation,
        familyId: plan.familyId,
        createdAt: now,
        updatedAt: now,
      }),
    )
  }

  // Pupils, their guardian links and their places.
  const date = today()
  const studentIdByRow = new Map<number, string>()
  for (const [index, p] of pupils.entries()) {
    const studentId = crypto.randomUUID()
    const rowNumber = rows[index]!.rowNumber
    studentIdByRow.set(rowNumber, studentId)
    created.studentIds.push(studentId)
    const admissionNumber = p.admissionNumber
      ?? (await allocateAdmissionNumber(client, campusId)).number
    p.admissionNumber = admissionNumber
    statements.push(
      client.insert(students).values({
        id: studentId,
        campusId,
        admissionNumber,
        firstName: p.firstName,
        lastName: p.lastName,
        otherNames: p.otherNames,
        gender: p.gender,
        dateOfBirth: p.dateOfBirth,
        status: p.status,
        address: p.address,
        stateOfOrigin: p.stateOfOrigin,
        lga: p.lga,
        religion: p.religion,
        previousSchool: p.previousSchool,
        familyId: p.familyGroup ? familyByGroup.get(p.familyGroup) ?? null : null,
        // Already at the school: one-off items were paid before the system.
        entryType: 'returning',
        currentClassId: p.classId,
        enrolledAt: p.classId ? date : null,
        createdAt: now,
        updatedAt: now,
      }),
    )
    for (const g of p.guardians) {
      statements.push(
        client.insert(studentParents).values({
          studentId,
          parentId: guardians.get(g.key)!.id,
          relationship: g.relationship,
          isPrimary: g.isPrimary,
          isEmergencyContact: true,
          createdAt: now,
        }),
      )
    }
    if (p.classId && job.sessionId) {
      const enrollmentId = crypto.randomUUID()
      created.enrollmentIds.push(enrollmentId)
      statements.push(
        client.insert(studentEnrollments).values({
          id: enrollmentId,
          studentId,
          campusId,
          sessionId: job.sessionId,
          termId: job.termId ?? null,
          classId: p.classId,
          enrollmentDate: date,
          status: 'active',
          createdAt: now,
          updatedAt: now,
        }),
      )
    }
  }

  // Remember every id before writing, so a failure part-way can be undone.
  const remember = (extra: Partial<JobResult>, set: Partial<typeof importJobs.$inferInsert> = {}) =>
    client
      .update(importJobs)
      .set({
        ...set,
        resultJson: JSON.stringify({
          ...parseJson<JobResult>(job.resultJson ?? null, {}),
          created,
          ...extra,
        } satisfies JobResult),
        updatedAt: new Date().toISOString(),
      })
      .where(eq(importJobs.id, id))
  await remember({})

  const fail = async (step: string, e: unknown): Promise<never> => {
    const message = `${step}: ${e instanceof Error ? e.message : String(e)}`
    await remember({ failure: message }, { status: 'failed' })
    throw smsConflict(
      `The import stopped part-way (${step.toLowerCase()}). Use "Undo batch" to remove what was created, fix the file and try again.`,
    )
  }

  try {
    await runStatementBatches(client, statements)
  } catch (e) {
    await fail('Saving pupils, guardians and families', e)
  }

  // Opening balances: one issued bill each, shown as brought forward.
  for (const [index, p] of pupils.entries()) {
    if (p.openingBalanceKobo <= 0) continue
    try {
      const invoice = await createInvoice(
        {
          studentId: studentIdByRow.get(rows[index]!.rowNumber)!,
          sessionId: job.sessionId!,
          termId: null,
          issueDate: date,
          dueDate: null,
          notes: 'Opening balance brought forward',
          items: [{ feeHeadId: null, description: OPENING_BALANCE_DESCRIPTION, unitAmount: p.openingBalanceKobo, quantity: 1 }],
        },
        actor.finance!,
        null,
        { kind: 'opening_balance', applyAutoDiscounts: false },
      )
      created.invoiceIds.push(invoice.id)
      await issueInvoice(invoice.id, actor.finance!)
    } catch (e) {
      await fail(`Recording the opening balance for ${p.firstName} ${p.lastName}`, e)
    }
  }

  const byNumber = new Map(staged.map((r) => [r.rowNumber, r]))
  await runStatementBatches(client, [
    ...rows.map((row, index) =>
      client
        .update(importJobRows)
        .set({
          status: 'committed',
          normalizedJson: JSON.stringify(pupils[index]),
          createdRecordId: studentIdByRow.get(row.rowNumber)!,
        })
        .where(eq(importJobRows.id, byNumber.get(row.rowNumber)!.id)),
    ),
  ])
  await remember({ failure: null }, { status: 'committed', committedRows: pupils.length, committedAt: now })
  return getImportJob(id)
}

// ---------------------------------------------------------------------------
// Undo
// ---------------------------------------------------------------------------

async function idsWhere(
  client: SmsDb,
  ids: string[],
  query: (chunk: string[]) => Promise<{ id: string }[]>,
): Promise<Set<string>> {
  const found = new Set<string>()
  for (const chunk of chunkRows(ids, 1, 90)) {
    for (const row of await query(chunk)) found.add(row.id)
  }
  return found
}

/**
 * Removes exactly what the batch created. Refused once anything else has
 * happened to its pupils (payments, other bills, attendance, scores, a
 * portal account, a later enrolment): then the records are real and must
 * be corrected one by one. Opening-balance bills are reversed in the
 * ledger, not erased from it.
 */
export async function rollbackImportJob(
  id: string,
  actor: { userId: string | null },
): Promise<ImportJobDetail> {
  const client = await db()
  const record = await fetchJobRecord(client, id)
  if (!record) throw smsNotFound('Import batch not found.')
  const job = record.job
  if (job.status !== 'committed' && job.status !== 'failed') {
    throw smsConflict('Only a committed or stopped batch can be undone.')
  }

  const rows = await client.select().from(importJobRows).where(eq(importJobRows.jobId, id))
  const result = parseJson<JobResult>(job.resultJson ?? null, {})
  // Batches from before Phase 4 only recorded the pupils.
  const c = result.created ?? {
    familyIds: [],
    parentIds: [],
    linkedParentIds: [],
    studentIds: rows.map((r) => r.createdRecordId).filter((v): v is string => Boolean(v)),
    enrollmentIds: [],
    invoiceIds: [],
  }
  const studentIds = [
    ...(await idsWhere(client, c.studentIds, (chunk) =>
      client.select({ id: students.id }).from(students).where(inArray(students.id, chunk)),
    )),
  ]
  const ownInvoices = new Set(c.invoiceIds)
  const ownEnrolments = new Set(c.enrollmentIds)

  const problems: string[] = []
  const check = async (label: string, query: (chunk: string[]) => Promise<{ id: string }[]>) => {
    const hits = await idsWhere(client, studentIds, query)
    if (hits.size > 0) problems.push(`${hits.size} pupil(s) ${label}`)
  }
  await check('have a portal account', (chunk) =>
    client.select({ id: students.id }).from(students).where(and(inArray(students.id, chunk), isNotNull(students.userId))),
  )
  await check('have payments', (chunk) =>
    client.select({ id: payments.studentId }).from(payments).where(inArray(payments.studentId, chunk)),
  )
  await check('have bills from after the import', async (chunk) =>
    (
      await client
        .select({ id: studentInvoices.studentId, invoiceId: studentInvoices.id })
        .from(studentInvoices)
        .where(inArray(studentInvoices.studentId, chunk))
    ).filter((r) => !ownInvoices.has(r.invoiceId)),
  )
  await check('have been placed again since', async (chunk) =>
    (
      await client
        .select({ id: studentEnrollments.studentId, enrollmentId: studentEnrollments.id })
        .from(studentEnrollments)
        .where(inArray(studentEnrollments.studentId, chunk))
    ).filter((r) => !ownEnrolments.has(r.enrollmentId)),
  )
  await check('have attendance marked', (chunk) =>
    client.select({ id: attendanceRecords.studentId }).from(attendanceRecords).where(inArray(attendanceRecords.studentId, chunk)),
  )
  await check('have scores or report cards', async (chunk) => [
    ...(await client.select({ id: assessmentScores.studentId }).from(assessmentScores).where(inArray(assessmentScores.studentId, chunk))),
    ...(await client.select({ id: examScores.studentId }).from(examScores).where(inArray(examScores.studentId, chunk))),
    ...(await client.select({ id: reportCards.studentId }).from(reportCards).where(inArray(reportCards.studentId, chunk))),
  ])
  const invoices = c.invoiceIds.length
    ? (
        await Promise.all(
          chunkRows(c.invoiceIds, 1, 90).map((chunk) =>
            client
              .select({
                id: studentInvoices.id,
                invoiceNumber: studentInvoices.invoiceNumber,
                balance: studentInvoices.balance,
                amountPaid: studentInvoices.amountPaid,
              })
              .from(studentInvoices)
              .where(inArray(studentInvoices.id, chunk)),
          ),
        )
      ).flat()
    : []
  if (invoices.some((i) => i.amountPaid > 0)) problems.push('an opening balance has been paid towards')
  if (invoices.length > 0) {
    const approvals = await idsWhere(client, invoices.map((i) => i.id), (chunk) =>
      client
        .select({ id: financeApprovalRequests.id })
        .from(financeApprovalRequests)
        .where(inArray(financeApprovalRequests.invoiceId, chunk)),
    )
    if (approvals.size > 0) problems.push('an opening balance has an approval request')
  }
  if (problems.length > 0) {
    throw smsConflict(
      `This batch can't be undone because ${problems.join(', ')}. Correct those pupils one by one instead.`,
    )
  }

  const now = new Date().toISOString()
  const statements: D1BatchItem[] = []
  for (const invoice of invoices) {
    statements.push(
      ...(await invoiceReversalStatements(client, {
        invoiceId: invoice.id,
        invoiceNumber: invoice.invoiceNumber,
        amountKobo: invoice.balance,
        reason: 'import_undo',
        postedById: actor.userId,
        postedAt: now,
      })),
      client.delete(studentInvoices).where(eq(studentInvoices.id, invoice.id)),
    )
  }
  // Enrolments and guardian links go with the pupil (cascade).
  for (const chunk of chunkRows(studentIds, 1, 90)) {
    statements.push(client.delete(students).where(inArray(students.id, chunk)))
  }
  await runStatementBatches(client, statements)

  // Guardians the batch created, unless they now have other children or
  // a portal account; existing guardians lose only the family it gave them.
  const cleanup: D1BatchItem[] = []
  const stillLinked = await idsWhere(client, c.parentIds, (chunk) =>
    client
      .select({ id: studentParents.parentId })
      .from(studentParents)
      .where(inArray(studentParents.parentId, chunk)),
  )
  const withAccount = await idsWhere(client, c.parentIds, (chunk) =>
    client.select({ id: parents.id }).from(parents).where(and(inArray(parents.id, chunk), isNotNull(parents.userId))),
  )
  const removableParents = c.parentIds.filter((p) => !stillLinked.has(p) && !withAccount.has(p))
  for (const chunk of chunkRows(removableParents, 1, 90)) {
    cleanup.push(client.delete(parents).where(inArray(parents.id, chunk)))
  }
  for (const chunk of chunkRows(c.linkedParentIds, 1, 90)) {
    if (c.familyIds.length === 0) break
    cleanup.push(
      client
        .update(parents)
        .set({ familyId: null, updatedAt: now })
        .where(and(inArray(parents.id, chunk), inArray(parents.familyId, c.familyIds))),
    )
  }
  if (cleanup.length > 0) await runStatementBatches(client, cleanup)

  // Families the batch created, once nobody is left in them.
  const occupied = new Set<string>()
  for (const chunk of chunkRows(c.familyIds, 1, 90)) {
    const [kids, adults] = await Promise.all([
      client.select({ id: students.familyId }).from(students).where(inArray(students.familyId, chunk)),
      client.select({ id: parents.familyId }).from(parents).where(inArray(parents.familyId, chunk)),
    ])
    for (const r of [...kids, ...adults]) if (r.id) occupied.add(r.id)
  }
  const emptyFamilies = c.familyIds.filter((f) => !occupied.has(f))
  const finish: D1BatchItem[] = []
  for (const chunk of chunkRows(emptyFamilies, 1, 90)) {
    finish.push(client.delete(families).where(inArray(families.id, chunk)))
  }
  finish.push(
    ...rows
      .filter((r) => r.status === 'committed')
      .map((r) => client.update(importJobRows).set({ status: 'rolled_back' }).where(eq(importJobRows.id, r.id))),
  )
  finish.push(
    client
      .update(importJobs)
      .set({ status: 'rolled_back', rolledBackAt: now, updatedAt: now })
      .where(eq(importJobs.id, id)),
  )
  await runStatementBatches(client, finish)
  return getImportJob(id)
}

export type { PupilImportPayload }
