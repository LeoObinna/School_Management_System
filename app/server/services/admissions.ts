/**
 * Admissions domain service (README §20, Phase 9).
 *
 *   Application -> Documents -> Review -> Assessment/Interview
 *   -> Decision -> Admission -> Enrollment
 *
 * Phase 9 is staff-intake only: applicants have no login accounts and
 * every route is permission-guarded, so the actor only carries a user
 * id. Documents are R2 objects with metadata here; the final conversion
 * creates a student record (and optionally a guardian parent) plus an
 * enrollment inside one transaction.
 */
import {
  and,
  asc,
  desc,
  eq,
  inArray,
  like,
  or,
  sql,
  type SQL,
} from 'drizzle-orm'
import {
  runBatch,
  type D1BatchItem,
  type SmsDb,
} from '../utils/pagination'
import {
  isUniqueViolation,
  smsConflict,
  smsFieldError,
  smsNotFound,
} from '../utils/http-errors'
import { toJsonList, toJsonModel } from '../utils/serialize'
import {
  academicSessions,
  admissionApplications,
  admissionAssessments,
  admissionDocuments,
  admissionGuardians,
  admissionOffers,
  classes,
  documents,
  studentInvoices,
  studentOnboardingItems,
} from '../../database/schema'
import type {
  ApplicationCreate,
  ApplicationListQuery,
  ApplicationUpdate,
  AssessmentCreate,
  AssessmentUpdate,
  DocumentCheck,
} from '../../shared/schemas'
import {
  ADMISSION_STATUS_LABELS,
  type AdmissionStatusQuery,
  type AdmissionStatusResponse,
  type PublicApplication,
} from '../../shared/schemas/public'
import { expireOfferIfDue } from './admission-offers'
import type {
  AdmissionApplication,
  AdmissionApplicationDetail,
  AdmissionApplicationListItem,
  AdmissionAssessment,
  AdmissionDocument,
  AdmissionGuardian,
  AdmissionOffer,
  AdmissionOnboardingItem,
  AdmissionStatus,
  Paginated,
} from '../../shared/types'

async function db(): Promise<SmsDb> {
  return (await import('../utils/db')).db
}

export interface AdmissionsActor {
  userId: string
}

// ---------------------------------------------------------------------------
// Status workflow
// ---------------------------------------------------------------------------

const OPEN_STATUSES: AdmissionStatus[] = [
  'applied',
  'documents_submitted',
  'under_review',
  'assessment_scheduled',
  'assessed',
  'waitlisted',
  'accepted',
]

// Statuses from which staff may record a decision.
const DECIDABLE_STATUSES: AdmissionStatus[] = [
  'applied',
  'documents_submitted',
  'under_review',
  'assessment_scheduled',
  'assessed',
  'waitlisted',
]

function assertStatus(
  row: AdmissionApplication,
  allowed: AdmissionStatus[],
  message: string,
): void {
  if (!allowed.includes(row.status)) {
    throw smsConflict(
      `${message} Current status is "${row.status.replace('_', ' ')}".`,
    )
  }
}

// drizzle's and() is typed as SQL | undefined; collapse to SQL.
function all(conditions: Array<SQL | undefined>): SQL {
  return and(...conditions) ?? sql`true`
}

// ---------------------------------------------------------------------------
// Application numbering (APP-YYYY-NNNN)
// ---------------------------------------------------------------------------

async function allocateNumber(client: SmsDb): Promise<string> {
  const year = new Date().getFullYear()
  const rows = await client
    .select({ n: sql<number>`cast(count(*) as integer)` })
    .from(admissionApplications)
    .where(like(admissionApplications.applicationNumber, `APP-${year}-%`))
  const n = (Number(rows[0]?.n) || 0) + 1
  return `APP-${year}-${String(n).padStart(4, '0')}`
}

// D1 has no interactive transactions: the number is allocated with a
// pre-insert count, the insert is retried on a unique-index collision
// (concurrent numbering), and the detail is re-read afterwards. The
// caller supplies the insert values and gets the new row id back.
async function insertWithAppNumber(
  values: Omit<typeof admissionApplications.$inferInsert, 'applicationNumber'>,
): Promise<string> {
  const client = await db()
  const applicationId = values.id ?? crypto.randomUUID()
  for (let attempt = 0; attempt < 5; attempt++) {
    const number = await allocateNumber(client)
    try {
      await client.insert(admissionApplications).values({
        ...values,
        id: applicationId,
        applicationNumber: number,
        status: 'applied',
      })
      return applicationId
    } catch (error) {
      if (isUniqueViolation(error) && attempt < 4) continue
      throw error
    }
  }
  throw smsConflict('Could not allocate a unique application number.')
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

type ApplicationRow = typeof admissionApplications.$inferSelect

async function applicationOrThrow(
  client: SmsDb,
  id: string,
): Promise<ApplicationRow> {
  const [row] = await client
    .select()
    .from(admissionApplications)
    .where(eq(admissionApplications.id, id))
    .limit(1)
  if (!row) throw smsNotFound('Application not found.')
  return row
}

function applicationDocuments(client: SmsDb, applicationId: string) {
  return client
    .select()
    .from(admissionDocuments)
    .where(eq(admissionDocuments.applicationId, applicationId))
    .orderBy(asc(admissionDocuments.uploadedAt))
}

function applicationAssessments(client: SmsDb, applicationId: string) {
  return client
    .select()
    .from(admissionAssessments)
    .where(eq(admissionAssessments.applicationId, applicationId))
    .orderBy(
      asc(admissionAssessments.scheduledAt),
      asc(admissionAssessments.createdAt),
    )
}

export async function loadApplicationDetail(
  client: SmsDb,
  id: string,
): Promise<AdmissionApplicationDetail> {
  const [row, names, docRows, assessmentRows, guardianRows, offerRows] =
    await Promise.all([
      applicationOrThrow(client, id),
      client
        .select({
          sessionName: academicSessions.name,
          className: classes.name,
        })
        .from(admissionApplications)
        .leftJoin(
          academicSessions,
          eq(admissionApplications.sessionId, academicSessions.id),
        )
        .leftJoin(
          classes,
          eq(admissionApplications.intendedClassId, classes.id),
        )
        .where(eq(admissionApplications.id, id))
        .limit(1),
      applicationDocuments(client, id),
      applicationAssessments(client, id),
      client
        .select()
        .from(admissionGuardians)
        .where(eq(admissionGuardians.applicationId, id))
        .orderBy(
          desc(admissionGuardians.isPrimary),
          asc(admissionGuardians.createdAt),
        ),
      client
        .select({
          offer: admissionOffers,
          invoiceNumber: studentInvoices.invoiceNumber,
          invoiceStatus: studentInvoices.status,
          invoiceTotalKobo: studentInvoices.total,
          invoiceBalanceKobo: studentInvoices.balance,
        })
        .from(admissionOffers)
        .leftJoin(
          studentInvoices,
          eq(admissionOffers.acceptanceInvoiceId, studentInvoices.id),
        )
        .where(eq(admissionOffers.applicationId, id))
        .limit(1),
    ])

  const onboardingRows = row.admittedStudentId
    ? await client
        .select()
        .from(studentOnboardingItems)
        .where(eq(studentOnboardingItems.studentId, row.admittedStudentId))
        .orderBy(asc(studentOnboardingItems.createdAt))
    : []

  const offerRow = offerRows[0]
  const offer: AdmissionOffer | null = offerRow
    ? {
        ...toJsonModel<AdmissionOffer>(offerRow.offer),
        invoiceNumber: offerRow.invoiceNumber ?? null,
        invoiceStatus: offerRow.invoiceStatus ?? null,
        invoiceTotalKobo:
          offerRow.invoiceTotalKobo === null
            ? null
            : Number(offerRow.invoiceTotalKobo),
        invoiceBalanceKobo:
          offerRow.invoiceBalanceKobo === null
            ? null
            : Number(offerRow.invoiceBalanceKobo),
      }
    : null

  return {
    ...toJsonModel<AdmissionApplication>(row),
    sessionName: names[0]?.sessionName ?? null,
    className: names[0]?.className ?? null,
    documents: toJsonList<AdmissionDocument>(docRows),
    assessments: toJsonList<AdmissionAssessment>(assessmentRows),
    guardians: toJsonList<AdmissionGuardian>(guardianRows),
    offer,
    onboardingItems: toJsonList<AdmissionOnboardingItem>(onboardingRows),
  }
}

// Convert '' from form fields into undefined so old columns are preserved.
function blankToUndefined<T extends object>(input: T): T {
  const out: Record<string, unknown> = {}
  for (const [key, value] of Object.entries(input)) {
    out[key] = value === '' ? undefined : value
  }
  return out as T
}

// Empty strings from form fields mean "leave unchanged"; explicit null
// clears a nullable column.
function blank<T>(value: T | '' | null | undefined): T | null | undefined {
  return value === '' || value === undefined ? undefined : value
}

// ISO datetime strings become Date instances for timestamp columns.
function scheduledAtValue(
  value: string | null | undefined,
): string | null | undefined {
  if (value === null) return null
  return value ? new Date(value).toISOString() : undefined
}

// Recompute pipeline status after an assessment change.
function assessmentDerivedStatus(
  current: AdmissionStatus,
  hasOutcome: boolean,
  hasSchedule: boolean,
): AdmissionStatus | null {
  if (
    hasOutcome &&
    (current === 'under_review' || current === 'assessment_scheduled')
  ) {
    return 'assessed'
  }
  if (
    hasSchedule &&
    (current === 'applied' ||
      current === 'documents_submitted' ||
      current === 'under_review')
  ) {
    return 'assessment_scheduled'
  }
  return null
}

// ---------------------------------------------------------------------------
// Applications
// ---------------------------------------------------------------------------

export async function listApplications(
  query: ApplicationListQuery,
): Promise<Paginated<AdmissionApplicationListItem>> {
  const client = await db()
  const where: Array<SQL | undefined> = [
    query.sessionId
      ? eq(admissionApplications.sessionId, query.sessionId)
      : undefined,
    query.intendedClassId
      ? eq(admissionApplications.intendedClassId, query.intendedClassId)
      : undefined,
    query.campusId
      ? eq(admissionApplications.campusId, query.campusId)
      : undefined,
    query.status ? eq(admissionApplications.status, query.status) : undefined,
    query.offerStatus
      ? sql`exists (select 1 from admission_offers o where o.application_id = ${admissionApplications.id} and o.status = ${query.offerStatus})`
      : undefined,
  ]
  if (query.search) {
    const pattern = `%${query.search.trim()}%`
    where.push(
      or(
        like(admissionApplications.applicationNumber, pattern),
        like(admissionApplications.firstName, pattern),
        like(admissionApplications.lastName, pattern),
        like(admissionApplications.guardianName, pattern),
        like(admissionApplications.guardianPhone, pattern),
      )!,
    )
  }
  const filter = all(where)

  const totalRows = await client
    .select({ n: sql<number>`cast(count(*) as integer)` })
    .from(admissionApplications)
    .where(filter)
  const total = Number(totalRows[0]?.n) || 0

  const rows = await client
    .select({
      application: admissionApplications,
      sessionName: academicSessions.name,
      className: classes.name,
    })
    .from(admissionApplications)
    .leftJoin(
      academicSessions,
      eq(admissionApplications.sessionId, academicSessions.id),
    )
    .leftJoin(classes, eq(admissionApplications.intendedClassId, classes.id))
    .where(filter)
    .orderBy(desc(admissionApplications.createdAt))
    .limit(query.perPage)
    .offset((query.page - 1) * query.perPage)

  const ids = rows.map((r) => r.application.id)
  const [docAgg, assessAgg] = await Promise.all([
    ids.length
      ? client
          .select({
            applicationId: admissionDocuments.applicationId,
            n: sql<number>`cast(count(*) as integer)`,
          })
          .from(admissionDocuments)
          .where(inArray(admissionDocuments.applicationId, ids))
          .groupBy(admissionDocuments.applicationId)
      : Promise.resolve([]),
    ids.length
      ? client
          .select({
            applicationId: admissionAssessments.applicationId,
            n: sql<number>`cast(count(*) as integer)`,
          })
          .from(admissionAssessments)
          .where(inArray(admissionAssessments.applicationId, ids))
          .groupBy(admissionAssessments.applicationId)
      : Promise.resolve([]),
  ])
  const docCounts = new Map(docAgg.map((r) => [r.applicationId, Number(r.n)]))
  const assessCounts = new Map(
    assessAgg.map((r) => [r.applicationId, Number(r.n)]),
  )

  const data = rows.map((r) => ({
    ...toJsonModel<AdmissionApplication>(r.application),
    applicantName:
      `${r.application.firstName} ${r.application.lastName}`.trim(),
    sessionName: r.sessionName ?? null,
    className: r.className ?? null,
    documentCount: docCounts.get(r.application.id) ?? 0,
    assessmentCount: assessCounts.get(r.application.id) ?? 0,
  }))

  return {
    data,
    meta: {
      currentPage: query.page,
      perPage: query.perPage,
      total,
      lastPage: Math.max(1, Math.ceil(total / query.perPage)),
    },
  }
}

export async function getApplication(
  id: string,
): Promise<AdmissionApplicationDetail> {
  const client = await db()
  // Offer expiry is a lifecycle fact; materialise it before projecting.
  await expireOfferIfDue(id)
  return loadApplicationDetail(client, id)
}

export async function createApplication(
  input: ApplicationCreate,
): Promise<AdmissionApplicationDetail> {
  const values = blankToUndefined(input)
  const client = await db()
  if (values.sessionId) await assertSession(client, values.sessionId)
  if (values.intendedClassId) {
    await assertClass(client, values.intendedClassId)
  }

  const id = await insertWithAppNumber({ ...values })
  return loadApplicationDetail(client, id)
}

// ---------------------------------------------------------------------------
// Public website (Phase 18C)
// ---------------------------------------------------------------------------

/**
 * Public application submission. The session is always the current
 * academic session (never client-supplied) and the intended class must be
 * active. Returns only the allocated application number — no applicant
 * data is echoed to the unauthenticated caller.
 */
export async function createPublicApplication(
  input: PublicApplication,
): Promise<string> {
  const client = await db()
  const [session] = await client
    .select({ id: academicSessions.id })
    .from(academicSessions)
    .where(eq(academicSessions.isCurrent, true))
    .limit(1)

  if (input.intendedClassId) {
    const [klass] = await client
      .select({ id: classes.id })
      .from(classes)
      .where(
        and(
          eq(classes.id, input.intendedClassId),
          eq(classes.isActive, true),
        ),
      )
      .limit(1)
    if (!klass) throw smsFieldError('intendedClassId', 'Class not found.')
  }

  const { _website: _honeypot, ...fields } = input
  const detail = await createApplication({
    ...fields,
    sessionId: session?.id ?? null,
  })
  return detail.applicationNumber
}

/**
 * Loads one application and verifies guardian ownership using the same
 * factors as the public status check. Every mismatch is the same generic
 * 404 so application numbers cannot be enumerated.
 */
async function loadPublicApplication(
  client: SmsDb,
  query: AdmissionStatusQuery,
): Promise<typeof admissionApplications.$inferSelect> {
  const [row] = await client
    .select()
    .from(admissionApplications)
    .where(
      eq(
        admissionApplications.applicationNumber,
        query.applicationNumber.toUpperCase(),
      ),
    )
    .limit(1)

  const emailMatch =
    query.guardianEmail !== undefined &&
    row?.guardianEmail?.toLowerCase() === query.guardianEmail.toLowerCase()
  const phoneMatch =
    query.guardianPhone !== undefined &&
    query.guardianPhone !== '' &&
    row?.guardianPhone === query.guardianPhone

  if (!row || (!emailMatch && !phoneMatch)) {
    throw smsNotFound('No application matches those details.')
  }
  return row
}

/**
 * Public status check: exact match on application number plus the
 * guardian email (case-insensitive) or phone used on the application.
 * Every mismatch throws the same generic 404 so application numbers
 * cannot be enumerated.
 */
export async function getPublicApplicationStatus(
  query: AdmissionStatusQuery,
): Promise<AdmissionStatusResponse> {
  const client = await db()
  const row = await loadPublicApplication(client, query)

  return {
    applicationNumber: row.applicationNumber,
    status: row.status,
    statusLabel: ADMISSION_STATUS_LABELS[row.status] ?? row.status,
  }
}

/**
 * Resolves the application id for the public document upload after the
 * same guardian ownership check as the status lookup.
 */
export async function resolvePublicApplicationId(
  query: AdmissionStatusQuery,
): Promise<string> {
  const client = await db()
  const row = await loadPublicApplication(client, query)
  return row.id
}

export async function updateApplication(
  id: string,
  input: ApplicationUpdate,
): Promise<AdmissionApplicationDetail> {
  const client = await db()
  const row = await applicationOrThrow(client, id)
  assertStatus(
    toJsonModel<AdmissionApplication>(row),
    OPEN_STATUSES,
    'A decided, enrolled or withdrawn application cannot be edited.',
  )
  const values = blankToUndefined(input)
  if (values.sessionId) await assertSession(client, values.sessionId)
  if (values.intendedClassId) await assertClass(client, values.intendedClassId)

  const [updated] = await client
    .update(admissionApplications)
    .set({ ...values, updatedAt: new Date().toISOString() })
    .where(eq(admissionApplications.id, id))
    .returning()
  if (!updated) throw smsNotFound('Application not found.')
  return loadApplicationDetail(client, id)
}

// ---------------------------------------------------------------------------
// Workflow actions
// ---------------------------------------------------------------------------

export async function reviewApplication(
  id: string,
  notes: string | undefined,
  actor: AdmissionsActor,
): Promise<AdmissionApplicationDetail> {
  const client = await db()
  const row = await applicationOrThrow(client, id)
  assertStatus(
    toJsonModel<AdmissionApplication>(row),
    DECIDABLE_STATUSES,
    'Only open applications can be marked under review.',
  )
  await client
    .update(admissionApplications)
    .set({
      status: 'under_review',
      reviewedById: actor.userId,
      reviewedAt: new Date().toISOString(),
      decisionNotes: notes !== undefined ? notes : row.decisionNotes,
      updatedAt: new Date().toISOString(),
    })
    .where(eq(admissionApplications.id, id))
  return loadApplicationDetail(client, id)
}

export async function decideApplication(
  id: string,
  decision: 'accepted' | 'rejected',
  decisionNotes: string,
  actor: AdmissionsActor,
): Promise<AdmissionApplicationDetail> {
  const client = await db()
  const row = await applicationOrThrow(client, id)
  assertStatus(
    toJsonModel<AdmissionApplication>(row),
    DECIDABLE_STATUSES,
    `Application cannot be ${decision}.`,
  )
  await client
    .update(admissionApplications)
    .set({
      status: decision,
      decisionNotes,
      reviewedById: row.reviewedById ?? actor.userId,
      reviewedAt: row.reviewedAt ?? new Date().toISOString(),
      decidedAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    })
    .where(eq(admissionApplications.id, id))
  return loadApplicationDetail(client, id)
}

export async function waitlistApplication(
  id: string,
  notes: string | undefined,
): Promise<AdmissionApplicationDetail> {
  const client = await db()
  const row = await applicationOrThrow(client, id)
  assertStatus(
    toJsonModel<AdmissionApplication>(row),
    [
      'applied',
      'documents_submitted',
      'under_review',
      'assessment_scheduled',
      'assessed',
    ],
    'Application cannot be waitlisted.',
  )
  await client
    .update(admissionApplications)
    .set({
      status: 'waitlisted',
      decisionNotes: notes ?? row.decisionNotes,
      decidedAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    })
    .where(eq(admissionApplications.id, id))
  return loadApplicationDetail(client, id)
}

export async function withdrawApplication(
  id: string,
  notes: string | undefined,
): Promise<AdmissionApplicationDetail> {
  const client = await db()
  const row = await applicationOrThrow(client, id)
  assertStatus(
    toJsonModel<AdmissionApplication>(row),
    OPEN_STATUSES,
    'A terminal application cannot be withdrawn.',
  )
  await client
    .update(admissionApplications)
    .set({
      status: 'withdrawn',
      decisionNotes: notes ?? row.decisionNotes,
      updatedAt: new Date().toISOString(),
    })
    .where(eq(admissionApplications.id, id))
  return loadApplicationDetail(client, id)
}

// ---------------------------------------------------------------------------
// Assessments / interviews
// ---------------------------------------------------------------------------

export async function addAssessment(
  applicationId: string,
  input: AssessmentCreate,
  actor: AdmissionsActor,
): Promise<AdmissionApplicationDetail> {
  const client = await db()
  const app = await applicationOrThrow(client, applicationId)
  assertStatus(
    toJsonModel<AdmissionApplication>(app),
    OPEN_STATUSES,
    'Assessments cannot be added to a terminal application.',
  )

  const statements: D1BatchItem[] = [
    client.insert(admissionAssessments).values({
      applicationId,
      title: input.title,
      assessmentType: input.assessmentType,
      scheduledAt: scheduledAtValue(input.scheduledAt),
      score: blank(input.score),
      result: blank(input.result),
      notes: blank(input.notes),
      assessorId: actor.userId,
    }),
  ]
  const derived = assessmentDerivedStatus(
    app.status,
    Boolean(input.score || input.result),
    Boolean(input.scheduledAt),
  )
  if (derived) {
    statements.push(
      client
        .update(admissionApplications)
        .set({ status: derived, updatedAt: new Date().toISOString() })
        .where(eq(admissionApplications.id, applicationId)),
    )
  }
  await runBatch(client, statements)
  return loadApplicationDetail(client, applicationId)
}

export async function updateAssessment(
  applicationId: string,
  assessmentId: string,
  input: AssessmentUpdate,
): Promise<AdmissionApplicationDetail> {
  const client = await db()
  const [app, assessment] = await Promise.all([
    applicationOrThrow(client, applicationId),
    client
      .select()
      .from(admissionAssessments)
      .where(
        and(
          eq(admissionAssessments.id, assessmentId),
          eq(admissionAssessments.applicationId, applicationId),
        ),
      )
      .limit(1),
  ])
  if (!assessment[0]) throw smsNotFound('Assessment not found.')
  assertStatus(
    toJsonModel<AdmissionApplication>(app),
    OPEN_STATUSES,
    'Assessments cannot be edited on a terminal application.',
  )

  await client
    .update(admissionAssessments)
    .set({
      title: input.title,
      assessmentType: input.assessmentType,
      scheduledAt: scheduledAtValue(input.scheduledAt),
      score: blank(input.score),
      result: blank(input.result),
      notes: blank(input.notes),
      updatedAt: new Date().toISOString(),
    })
    .where(eq(admissionAssessments.id, assessmentId))

  const merged = { ...assessment[0], ...blankToUndefined(input) }
  const derived = assessmentDerivedStatus(
    app.status,
    Boolean(merged.score),
    Boolean(merged.scheduledAt),
  )
  if (derived) {
    await client
      .update(admissionApplications)
      .set({ status: derived, updatedAt: new Date().toISOString() })
      .where(eq(admissionApplications.id, applicationId))
  }
  return loadApplicationDetail(client, applicationId)
}

export async function deleteAssessment(
  applicationId: string,
  assessmentId: string,
): Promise<AdmissionApplicationDetail> {
  const client = await db()
  await applicationOrThrow(client, applicationId)
  const deleted = await client
    .delete(admissionAssessments)
    .where(
      and(
        eq(admissionAssessments.id, assessmentId),
        eq(admissionAssessments.applicationId, applicationId),
      ),
    )
    .returning({ id: admissionAssessments.id })
  if (deleted.length === 0) throw smsNotFound('Assessment not found.')
  return loadApplicationDetail(client, applicationId)
}

// ---------------------------------------------------------------------------
// Documents (R2 metadata; bytes are handled by the route layer)
// ---------------------------------------------------------------------------

export interface StoredDocumentInput {
  documentType: string
  objectKey: string
  fileName: string
  mimeType: string
  sizeBytes: number
}

export async function addDocument(
  applicationId: string,
  input: StoredDocumentInput,
  actor?: AdmissionsActor,
): Promise<AdmissionApplicationDetail> {
  const client = await db()
  const app = await applicationOrThrow(client, applicationId)
  assertStatus(
    toJsonModel<AdmissionApplication>(app),
    OPEN_STATUSES,
    'Documents cannot be added to a terminal application.',
  )

  const now = new Date().toISOString()
  const documentId = crypto.randomUUID()
  const statements: D1BatchItem[] = [
    // Central document record first: the admission row references it.
    client.insert(documents).values({
      id: documentId,
      campusId: app.campusId,
      ownerType: 'admission_application',
      ownerId: applicationId,
      objectKey: input.objectKey,
      fileName: input.fileName,
      mimeType: input.mimeType,
      sizeBytes: input.sizeBytes,
      title: `${input.documentType} — ${app.firstName} ${app.lastName}`.trim(),
      category: 'admission',
      visibility: 'admin',
      confidentialityLevel: 'restricted',
      status: 'submitted',
      createdById: actor?.userId ?? null,
      createdAt: now,
      updatedAt: now,
    }),
    client.insert(admissionDocuments).values({
      applicationId,
      ...input,
      documentId,
    }),
  ]
  if (app.status === 'applied') {
    statements.push(
      client
        .update(admissionApplications)
        .set({ status: 'documents_submitted', updatedAt: now })
        .where(eq(admissionApplications.id, applicationId)),
    )
  }
  await runBatch(client, statements)
  return loadApplicationDetail(client, applicationId)
}

/**
 * Records a staff verification decision on one admission document and
 * mirrors it onto the central document row.
 */
export async function verifyDocument(
  applicationId: string,
  documentId: string,
  input: DocumentCheck,
  actor: AdmissionsActor,
): Promise<AdmissionApplicationDetail> {
  const client = await db()
  await applicationOrThrow(client, applicationId)
  const [doc] = await client
    .select()
    .from(admissionDocuments)
    .where(
      and(
        eq(admissionDocuments.id, documentId),
        eq(admissionDocuments.applicationId, applicationId),
      ),
    )
    .limit(1)
  if (!doc) throw smsNotFound('Document not found.')

  const now = new Date().toISOString()
  const statements: D1BatchItem[] = [
    client
      .update(admissionDocuments)
      .set({
        checkStatus: input.status,
        verifiedById: actor.userId,
        verifiedAt: now,
        verificationNotes: input.notes ?? null,
      })
      .where(eq(admissionDocuments.id, documentId)),
  ]
  if (doc.documentId) {
    statements.push(
      client
        .update(documents)
        .set({
          status: input.status === 'verified' ? 'approved' : 'rejected',
          approvedById: actor.userId,
          approvedAt: now,
          rejectionReason:
            input.status === 'rejected' ? input.notes ?? null : null,
          updatedAt: now,
        })
        .where(eq(documents.id, doc.documentId)),
    )
  }
  await runBatch(client, statements)
  return loadApplicationDetail(client, applicationId)
}

export async function getDocumentForDownload(
  applicationId: string,
  documentId: string,
): Promise<AdmissionDocument> {
  const client = await db()
  await applicationOrThrow(client, applicationId)
  const [row] = await client
    .select()
    .from(admissionDocuments)
    .where(
      and(
        eq(admissionDocuments.id, documentId),
        eq(admissionDocuments.applicationId, applicationId),
      ),
    )
    .limit(1)
  if (!row) throw smsNotFound('Document not found.')
  return toJsonModel<AdmissionDocument>(row)
}

export async function deleteDocument(
  applicationId: string,
  documentId: string,
): Promise<{ detail: AdmissionApplicationDetail; objectKey: string }> {
  const client = await db()
  await applicationOrThrow(client, applicationId)
  const [row] = await client
    .select()
    .from(admissionDocuments)
    .where(
      and(
        eq(admissionDocuments.id, documentId),
        eq(admissionDocuments.applicationId, applicationId),
      ),
    )
    .limit(1)
  if (!row) throw smsNotFound('Document not found.')

  const statements: D1BatchItem[] = [
    client
      .delete(admissionDocuments)
      .where(eq(admissionDocuments.id, documentId)),
  ]
  if (row.documentId) {
    statements.push(
      client
        .update(documents)
        .set({ status: 'archived', updatedAt: new Date().toISOString() })
        .where(eq(documents.id, row.documentId)),
    )
  }
  await runBatch(client, statements)
  const detail = await loadApplicationDetail(client, applicationId)
  return { detail, objectKey: row.objectKey }
}

// ---------------------------------------------------------------------------
// Referential checks
// ---------------------------------------------------------------------------

async function assertSession(client: SmsDb, sessionId: string): Promise<void> {
  const [row] = await client
    .select({ id: academicSessions.id })
    .from(academicSessions)
    .where(eq(academicSessions.id, sessionId))
    .limit(1)
  if (!row) throw smsFieldError('sessionId', 'Academic session not found.')
}

async function assertClass(client: SmsDb, classId: string): Promise<void> {
  const [row] = await client
    .select({ id: classes.id })
    .from(classes)
    .where(eq(classes.id, classId))
    .limit(1)
  if (!row) throw smsFieldError('intendedClassId', 'Class not found.')
}
