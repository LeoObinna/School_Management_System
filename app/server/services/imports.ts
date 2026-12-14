/**
 * Staged CSV import service (Phase 9).
 *
 * Lifecycle: `validated` → `committed` → `rolled_back`. Nothing is
 * written to `students` until commit, and commit only writes rows the
 * planner marked valid. Rollback removes exactly the records the job
 * created and refuses if any of them has an enrolment (historical
 * placement must survive).
 */
import { and, asc, desc, eq, inArray } from 'drizzle-orm'
import {
  importJobRows,
  importJobs,
  studentEnrollments,
  students,
  users,
} from '../../database/schema'
import type {
  ImportErrorReport,
  ImportJob,
  ImportJobDetail,
  ImportJobRow,
  ImportJobStatus,
  ImportRowStatus,
  Paginated,
} from '../../shared/types'
import type {
  ImportJobCreate,
  ImportJobListQuery,
} from '../../shared/schemas'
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
import { parseCsvRecords, CsvParseError } from '../utils/imports/csv'
import {
  STUDENT_IMPORT_MAX_BYTES,
  STUDENT_IMPORT_MAX_ROWS,
  findCommitConflicts,
  partitionRollback,
  planStudentImport,
  validateStudentImportColumns,
  type StudentImportPayload,
  type StudentImportRowPlan,
} from '../utils/imports/student-import'

type JobRecord = typeof importJobs.$inferSelect
type RowRecord = typeof importJobRows.$inferSelect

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

function toJob(row: JobRecord, createdByName: string | null): ImportJob {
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
    createdByName,
    note: row.note ?? null,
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
    normalized: parseJson<Record<string, unknown> | null>(
      row.normalizedJson,
      null,
    ),
    errors: parseJson<string[]>(row.errorsJson, []),
    createdRecordId: row.createdRecordId ?? null,
  }
}

async function loadExistingAdmissionNumbers(
  client: SmsDb,
  admissionNumbers: string[],
): Promise<Set<string>> {
  const found = new Set<string>()
  const unique = [...new Set(admissionNumbers.filter(Boolean))]
  for (const chunk of chunkRows(unique, 1)) {
    const rows = await client
      .select({ admissionNumber: students.admissionNumber })
      .from(students)
      .where(inArray(students.admissionNumber, chunk))
    for (const row of rows) found.add(row.admissionNumber)
  }
  return found
}

function stagingValues(jobId: string, row: StudentImportRowPlan) {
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

function invalidCsv(message: string) {
  return smsFieldError('csv', message)
}

/** D1 allows at most 100 statements per batch; keep a safety margin. */
async function runStatementBatches(
  client: SmsDb,
  statements: D1BatchItem[],
): Promise<void> {
  for (const chunk of chunkRows(statements, 1, 90)) {
    await runBatch(client, chunk)
  }
}

/**
 * Parses, validates and persists a new batch. Structural CSV problems
 * return 422 with a `csv` field error; nothing is staged.
 */
export async function createImportJob(
  input: ImportJobCreate,
  actor: { userId: string | null },
): Promise<ImportJobDetail> {
  const byteLength = utf8ToBytes(input.csv).byteLength
  if (byteLength > STUDENT_IMPORT_MAX_BYTES) {
    throw invalidCsv(
      `The file is ${byteLength} bytes; the limit is ${STUDENT_IMPORT_MAX_BYTES}.`,
    )
  }

  let parsed
  try {
    parsed = parseCsvRecords(input.csv)
  } catch (error) {
    if (error instanceof CsvParseError) throw invalidCsv(error.message)
    throw error
  }

  const headerErrors = validateStudentImportColumns(parsed.headers)
  if (headerErrors.length > 0) throw invalidCsv(headerErrors.join(' '))
  if (parsed.records.length === 0) {
    throw invalidCsv('The file has a header but no data rows.')
  }
  if (parsed.records.length > STUDENT_IMPORT_MAX_ROWS) {
    throw invalidCsv(
      `The file has ${parsed.records.length} rows; the limit is ${STUDENT_IMPORT_MAX_ROWS} per batch.`,
    )
  }

  const client = await db()
  const existing = await loadExistingAdmissionNumbers(
    client,
    parsed.records.map((record) => record.values.admission_number ?? ''),
  )
  const plan = planStudentImport(parsed.records, {
    existingAdmissionNumbers: existing,
  })

  const jobId = crypto.randomUUID()
  const now = new Date().toISOString()
  const checksum = await sha256Hex(utf8ToBytes(input.csv))

  await client.insert(importJobs).values({
    id: jobId,
    target: 'students',
    filename: input.filename,
    status: 'validated',
    sourceText: input.csv,
    sourceChecksum: checksum,
    totalRows: plan.summary.total,
    validRows: plan.summary.valid,
    errorRows: plan.summary.errors,
    committedRows: 0,
    createdById: actor.userId,
    note: input.note ?? null,
    createdAt: now,
    updatedAt: now,
  })

  const statements: D1BatchItem[] = []
  for (const chunk of chunkRows(plan.rows, 8)) {
    statements.push(
      client.insert(importJobRows).values(
        chunk.map((row) => stagingValues(jobId, row)),
      ),
    )
  }
  await runStatementBatches(client, statements)

  return getImportJob(jobId)
}

async function fetchJobRecord(client: SmsDb, id: string) {
  const rows = await client
    .select({ job: importJobs, createdByName: users.name })
    .from(importJobs)
    .leftJoin(users, eq(importJobs.createdById, users.id))
    .where(eq(importJobs.id, id))
    .limit(1)
  return rows[0] ?? null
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
  return {
    ...toJob(record.job, record.createdByName ?? null),
    rows: rows.map(toRow),
  }
}

export async function listImportJobs(
  query: ImportJobListQuery,
): Promise<Paginated<ImportJob>> {
  const client = await db()
  const where = query.status ? eq(importJobs.status, query.status) : undefined
  const result = await smsPaginate<ImportJob>(client, {
    table: importJobs,
    where,
    orderBy: desc(importJobs.createdAt),
    page: query.page,
    perPage: query.perPage,
  })

  const creatorIds = [
    ...new Set(result.data.map((job) => job.createdById).filter(Boolean)),
  ] as string[]
  const names = new Map<string, string>()
  if (creatorIds.length > 0) {
    const creators = await client
      .select({ id: users.id, name: users.name })
      .from(users)
      .where(inArray(users.id, creatorIds))
    for (const creator of creators) names.set(creator.id, creator.name)
  }

  result.data = result.data.map((job) => ({
    ...job,
    createdByName: job.createdById
      ? names.get(job.createdById) ?? null
      : null,
  }))
  return result
}

/** Error-report payload used by the JSON/CSV/XLSX export route. */
export async function getImportErrorReport(
  id: string,
): Promise<ImportErrorReport> {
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
      .map((row) => ({
        rowNumber: row.rowNumber,
        errors: row.errors,
        raw: row.raw,
      })),
  }
}

/**
 * Writes every staging row still marked valid.
 *
 * Inserts happen first; row statuses are updated afterwards. If a write
 * fails midway the batch stays `validated`, and re-running commit fences
 * the already-inserted admission numbers as conflicts rather than
 * duplicating them.
 */
export async function commitImportJob(
  id: string,
  actor: { userId: string | null },
): Promise<ImportJobDetail> {
  const client = await db()
  const record = await fetchJobRecord(client, id)
  if (!record) throw smsNotFound('Import batch not found.')
  if (record.job.status === 'committed') {
    throw smsConflict('This batch is already committed.')
  }
  if (record.job.status !== 'validated') {
    throw smsConflict(`A ${record.job.status} batch cannot be committed.`)
  }

  const staged = await client
    .select()
    .from(importJobRows)
    .where(
      and(eq(importJobRows.jobId, id), eq(importJobRows.status, 'valid')),
    )
    .orderBy(asc(importJobRows.rowNumber))
  if (staged.length === 0) {
    throw smsConflict('This batch has no valid rows to commit.')
  }

  const withPayload: Array<{
    row: RowRecord
    payload: StudentImportPayload
  }> = []
  for (const row of staged) {
    const payload = parseJson<StudentImportPayload | null>(
      row.normalizedJson,
      null,
    )
    if (payload) withPayload.push({ row, payload })
  }

  const existing = await loadExistingAdmissionNumbers(
    client,
    withPayload.map((entry) => entry.payload.admissionNumber),
  )
  const conflicts = findCommitConflicts(
    withPayload.map((entry) => ({
      rowNumber: entry.row.rowNumber,
      normalized: entry.payload,
    })),
    existing,
  )

  const now = new Date().toISOString()

  if (conflicts.length > 0) {
    const conflictRows = new Set(conflicts.map((conflict) => conflict.rowNumber))
    const updates: D1BatchItem[] = []
    for (const entry of withPayload) {
      if (!conflictRows.has(entry.row.rowNumber)) continue
      const errors = [
        ...parseJson<string[]>(entry.row.errorsJson, []),
        'Admission number already exists.',
      ]
      updates.push(
        client
          .update(importJobRows)
          .set({ status: 'error', errorsJson: JSON.stringify(errors) })
          .where(eq(importJobRows.id, entry.row.id)),
      )
    }
    updates.push(
      client
        .update(importJobs)
        .set({
          validRows: record.job.validRows - conflicts.length,
          errorRows: record.job.errorRows + conflicts.length,
          updatedAt: now,
        })
        .where(eq(importJobs.id, id)),
    )
    await runStatementBatches(client, updates)
    throw smsConflict(
      `Commit blocked: ${conflicts.length} admission number(s) were created after validation.`,
    )
  }

  const toInsert = withPayload.map((entry) => ({
    id: crypto.randomUUID(),
    admissionNumber: entry.payload.admissionNumber,
    firstName: entry.payload.firstName,
    lastName: entry.payload.lastName,
    otherNames: entry.payload.otherNames,
    gender: entry.payload.gender,
    dateOfBirth: entry.payload.dateOfBirth,
    status: entry.payload.status,
    entryType: 'new' as const,
    createdAt: now,
    updatedAt: now,
  }))

  const insertStatements: D1BatchItem[] = []
  for (const chunk of chunkRows(toInsert, 9)) {
    insertStatements.push(client.insert(students).values(chunk))
  }
  await runBatch(client, insertStatements)

  const rowUpdates: D1BatchItem[] = withPayload.map((entry, index) =>
    client
      .update(importJobRows)
      .set({
        status: 'committed',
        createdRecordId: toInsert[index]!.id,
      })
      .where(eq(importJobRows.id, entry.row.id)),
  )
  if (rowUpdates.length > 0) await runStatementBatches(client, rowUpdates)

  await client
    .update(importJobs)
    .set({
      status: 'committed',
      committedRows: toInsert.length,
      committedAt: now,
      updatedAt: now,
    })
    .where(eq(importJobs.id, id))

  return getImportJob(id)
}

/**
 * Deletes the records this batch created. Refuses (409) when any of them
 * has an enrolment, because placement history must never be rewritten.
 */
export async function rollbackImportJob(
  id: string,
): Promise<ImportJobDetail> {
  const client = await db()
  const record = await fetchJobRecord(client, id)
  if (!record) throw smsNotFound('Import batch not found.')
  if (record.job.status !== 'committed') {
    throw smsConflict('Only a committed batch can be rolled back.')
  }

  const rows = await client
    .select()
    .from(importJobRows)
    .where(
      and(
        eq(importJobRows.jobId, id),
        eq(importJobRows.status, 'committed'),
      ),
    )
  const recordIds = rows
    .map((row) => row.createdRecordId)
    .filter((value): value is string => Boolean(value))
  if (recordIds.length === 0) {
    throw smsConflict('This batch has no committed records to roll back.')
  }

  const blocked = new Set<string>()
  for (const chunk of chunkRows(recordIds, 1)) {
    const enrollments = await client
      .select({ studentId: studentEnrollments.studentId })
      .from(studentEnrollments)
      .where(inArray(studentEnrollments.studentId, chunk))
    for (const enrollment of enrollments) blocked.add(enrollment.studentId)
  }

  const { deletable, blocked: blockedIds } = partitionRollback(
    recordIds,
    blocked,
  )
  if (blockedIds.length > 0) {
    throw smsConflict(
      `Rollback blocked: ${blockedIds.length} imported student(s) already have an enrolment.`,
    )
  }

  for (const chunk of chunkRows(deletable, 1)) {
    await client.delete(students).where(inArray(students.id, chunk))
  }

  const now = new Date().toISOString()
  const updates: D1BatchItem[] = rows.map((row) =>
    client
      .update(importJobRows)
      .set({ status: 'rolled_back' })
      .where(eq(importJobRows.id, row.id)),
  )
  if (updates.length > 0) await runStatementBatches(client, updates)

  await client
    .update(importJobs)
    .set({ status: 'rolled_back', rolledBackAt: now, updatedAt: now })
    .where(eq(importJobs.id, id))

  return getImportJob(id)
}
