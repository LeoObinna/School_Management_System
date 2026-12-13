/**
 * Admissions tables (README §20).
 *
 * Application -> Documents -> Review -> Assessment/Interview -> Decision
 * -> Admission -> Enrollment.
 *
 * Documents are R2 objects with metadata here. A successful admission
 * can transition into a students record + enrollment (Phase 9).
 *
 * Phase 2 of the D1 migration (2026-09-22) converted PG types to
 * SQLite/D1: `uuid` → `text` IDs, `varchar` → `text`, `timestamp` →
 * text ISO-8601, `date` → text YYYY-MM-DD, `bigint` size_bytes →
 * `integer` (SQLite INTEGER is 64-bit).
 */
import {
  sqliteTable,
  text,
  integer,
  uniqueIndex,
  index,
} from 'drizzle-orm/sqlite-core'
import { users } from './core'
import { classes } from './academics'
import { campuses } from './campus'
import { documents } from './documents'
import { studentInvoices } from './finance'
import { students } from './people'
import {
  admissionOfferStatusEnum,
  admissionStatusEnum,
  documentCheckStatusEnum,
  genderEnum,
} from './enums'

// ---------------------------------------------------------------------------
// Admission applications
// ---------------------------------------------------------------------------
export const admissionApplications = sqliteTable(
  'admission_applications',
  {
    id: text('id')
      .primaryKey()
      .$defaultFn(() => crypto.randomUUID()),
    applicationNumber: text('application_number').notNull(),
    sessionId: text('session_id'),
    intendedClassId: text('intended_class_id').references(() => classes.id, {
      onDelete: 'set null',
    }),
    firstName: text('first_name').notNull(),
    lastName: text('last_name').notNull(),
    otherNames: text('other_names'),
    gender: genderEnum('gender'),
    dateOfBirth: text('date_of_birth'),
    nationality: text('nationality'),
    guardianName: text('guardian_name'),
    guardianPhone: text('guardian_phone'),
    guardianEmail: text('guardian_email'),
    address: text('address'),
    status: admissionStatusEnum('status').default('applied').notNull(),
    previousSchool: text('previous_school'),
    decisionNotes: text('decision_notes'),
    // Phase 2 (migration 0018): campus ownership, enquiry attribution and
    // offer/decision timestamps. `workflowVersion` bumps on every
    // transition so callers can detect stale state before retrying.
    campusId: text('campus_id').references(() => campuses.id, {
      onDelete: 'restrict',
    }),
    enquirySource: text('enquiry_source'),
    offerIssuedAt: text('offer_issued_at'),
    offerRespondedAt: text('offer_responded_at'),
    workflowVersion: integer('workflow_version').default(0).notNull(),
    reviewedById: text('reviewed_by_id').references(() => users.id, {
      onDelete: 'set null',
    }),
    reviewedAt: text('reviewed_at'),
    decidedAt: text('decided_at'),
    decidedById: text('decided_by_id').references(() => users.id, {
      onDelete: 'set null',
    }),
    admittedStudentId: text('admitted_student_id'), // linked after conversion
    createdAt: text('created_at')
      .$defaultFn(() => new Date().toISOString())
      .notNull(),
    updatedAt: text('updated_at')
      .$defaultFn(() => new Date().toISOString())
      .notNull(),
  },
  (t) => ({
    applicationNoIdx: uniqueIndex('admission_apps_no_idx').on(
      t.applicationNumber,
    ),
    statusIdx: index('admission_apps_status_idx').on(t.status),
  }),
)

// ---------------------------------------------------------------------------
// Admission documents (R2 metadata)
// ---------------------------------------------------------------------------
export const admissionDocuments = sqliteTable('admission_documents', {
  id: text('id')
    .primaryKey()
    .$defaultFn(() => crypto.randomUUID()),
  applicationId: text('application_id')
    .notNull()
    .references(() => admissionApplications.id, { onDelete: 'cascade' }),
  documentType: text('document_type').notNull(),
  objectKey: text('object_key').notNull(),
  fileName: text('file_name').notNull(),
  mimeType: text('mime_type'),
  sizeBytes: integer('size_bytes'),
  // Phase 2: every admission upload is also registered in the central
  // `documents` store so retention/versioning applies to it. Metadata is
  // duplicated by design — this row keeps the application linkage and
  // the verification decision.
  documentId: text('document_id').references(() => documents.id, {
    onDelete: 'set null',
  }),
  checkStatus: documentCheckStatusEnum('check_status')
    .default('pending')
    .notNull(),
  verifiedById: text('verified_by_id').references(() => users.id, {
    onDelete: 'set null',
  }),
  verifiedAt: text('verified_at'),
  verificationNotes: text('verification_notes'),
  uploadedAt: text('uploaded_at')
    .$defaultFn(() => new Date().toISOString())
    .notNull(),
})

// ---------------------------------------------------------------------------
// Admission assessments / interviews
// ---------------------------------------------------------------------------
export const admissionAssessments = sqliteTable('admission_assessments', {
  id: text('id')
    .primaryKey()
    .$defaultFn(() => crypto.randomUUID()),
  applicationId: text('application_id')
    .notNull()
    .references(() => admissionApplications.id, { onDelete: 'cascade' }),
  title: text('title').notNull(),
  assessmentType: text('assessment_type'), // exam/interview
  scheduledAt: text('scheduled_at'),
  score: text('score'),
  result: text('result'), // pass/fail/consider
  assessorId: text('assessor_id').references(() => users.id, {
    onDelete: 'set null',
  }),
  notes: text('notes'),
  createdAt: text('created_at')
    .$defaultFn(() => new Date().toISOString())
    .notNull(),
  updatedAt: text('updated_at')
    .$defaultFn(() => new Date().toISOString())
    .notNull(),
})

// ---------------------------------------------------------------------------
// Admission guardians (Phase 2)
//
// Multiple guardians per application replace the single guardian-name
// columns. Proposed portal permissions are copied onto the
// `student_parents` link at enrolment so separated guardians can have
// different visibility.
// ---------------------------------------------------------------------------
export const admissionGuardians = sqliteTable(
  'admission_guardians',
  {
    id: text('id')
      .primaryKey()
      .$defaultFn(() => crypto.randomUUID()),
    applicationId: text('application_id')
      .notNull()
      .references(() => admissionApplications.id, { onDelete: 'cascade' }),
    firstName: text('first_name').notNull(),
    lastName: text('last_name').notNull(),
    otherNames: text('other_names'),
    relationship: text('relationship').default('guardian').notNull(),
    phone: text('phone'),
    email: text('email'),
    address: text('address'),
    occupation: text('occupation'),
    isPrimary: integer('is_primary', { mode: 'boolean' })
      .default(false)
      .notNull(),
    isEmergencyContact: integer('is_emergency_contact', {
      mode: 'boolean',
    })
      .default(false)
      .notNull(),
    canViewAcademic: integer('can_view_academic', { mode: 'boolean' })
      .default(true)
      .notNull(),
    canViewFinance: integer('can_view_finance', { mode: 'boolean' })
      .default(true)
      .notNull(),
    canViewMedical: integer('can_view_medical', { mode: 'boolean' })
      .default(false)
      .notNull(),
    canPickup: integer('can_pickup', { mode: 'boolean' })
      .default(false)
      .notNull(),
    canReceiveNotifications: integer('can_receive_notifications', {
      mode: 'boolean',
    })
      .default(true)
      .notNull(),
    isActive: integer('is_active', { mode: 'boolean' })
      .default(true)
      .notNull(),
    createdAt: text('created_at')
      .$defaultFn(() => new Date().toISOString())
      .notNull(),
    updatedAt: text('updated_at')
      .$defaultFn(() => new Date().toISOString())
      .notNull(),
  },
  (t) => ({
    applicationIdx: index('admission_guardians_application_idx').on(
      t.applicationId,
    ),
    emailIdx: index('admission_guardians_email_idx').on(t.email),
  }),
)

// ---------------------------------------------------------------------------
// Admission offers (Phase 2)
//
// One current offer per application. Issuing an offer also creates the
// `admitted` student (so the acceptance invoice keeps a student foreign
// key) and, when a fee is supplied, the acceptance invoice.
// ---------------------------------------------------------------------------
export const admissionOffers = sqliteTable(
  'admission_offers',
  {
    id: text('id')
      .primaryKey()
      .$defaultFn(() => crypto.randomUUID()),
    applicationId: text('application_id')
      .notNull()
      .references(() => admissionApplications.id, { onDelete: 'cascade' }),
    studentId: text('student_id').references(() => students.id, {
      onDelete: 'set null',
    }),
    status: admissionOfferStatusEnum('status').default('issued').notNull(),
    offerDocumentId: text('offer_document_id').references(() => documents.id, {
      onDelete: 'set null',
    }),
    acceptanceInvoiceId: text('acceptance_invoice_id').references(
      () => studentInvoices.id,
      { onDelete: 'set null' },
    ),
    acceptanceFeeKobo: integer('acceptance_fee_kobo').default(0).notNull(),
    offeredAt: text('offered_at').notNull(),
    expiresAt: text('expires_at').notNull(),
    respondedAt: text('responded_at'),
    notes: text('notes'),
    issuedById: text('issued_by_id').references(() => users.id, {
      onDelete: 'set null',
    }),
    respondedById: text('responded_by_id').references(() => users.id, {
      onDelete: 'set null',
    }),
    createdAt: text('created_at')
      .$defaultFn(() => new Date().toISOString())
      .notNull(),
    updatedAt: text('updated_at')
      .$defaultFn(() => new Date().toISOString())
      .notNull(),
  },
  (t) => ({
    applicationIdx: uniqueIndex('admission_offers_application_idx').on(
      t.applicationId,
    ),
    statusIdx: index('admission_offers_status_idx').on(t.status),
    expiryIdx: index('admission_offers_expiry_idx').on(t.expiresAt),
  }),
)

// ---------------------------------------------------------------------------
// Student ID sequences (Phase 2)
//
// Durable campus/year allocator. Values only ever increase, so a
// formatted admission number is never reused even after a student
// leaves or a record is archived. The UUID stays the immutable ID.
// ---------------------------------------------------------------------------
export const studentIdSequences = sqliteTable(
  'student_id_sequences',
  {
    id: text('id')
      .primaryKey()
      .$defaultFn(() => crypto.randomUUID()),
    campusId: text('campus_id')
      .notNull()
      .references(() => campuses.id, { onDelete: 'restrict' }),
    year: integer('year').notNull(),
    purpose: text('purpose').default('student').notNull(),
    nextValue: integer('next_value').default(1).notNull(),
    createdAt: text('created_at')
      .$defaultFn(() => new Date().toISOString())
      .notNull(),
    updatedAt: text('updated_at')
      .$defaultFn(() => new Date().toISOString())
      .notNull(),
  },
  (t) => ({
    scopeIdx: uniqueIndex('student_id_sequences_scope_idx').on(
      t.campusId,
      t.year,
      t.purpose,
    ),
  }),
)
