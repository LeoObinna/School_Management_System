/**
 * Student lifecycle, onboarding and ID cards (Phase 2).
 *
 * Historical identity is never deleted: lifecycle transitions append an
 * immutable event row, onboarding is a checklist of verifiable items and
 * ID cards are versioned records pointing at the central document store.
 */
import {
  sqliteTable,
  text,
  integer,
  uniqueIndex,
  index,
} from 'drizzle-orm/sqlite-core'
import { users } from './core'
import { students, parents } from './people'
import { studentEnrollments } from './enrollment'
import { admissionApplications } from './admissions'
import { documents } from './documents'
import {
  idCardOwnerTypeEnum,
  idCardStatusEnum,
  onboardingItemStatusEnum,
  onboardingItemTypeEnum,
  studentStatusEnum,
} from './enums'

// ---------------------------------------------------------------------------
// Student lifecycle events
// ---------------------------------------------------------------------------
export const studentLifecycleEvents = sqliteTable(
  'student_lifecycle_events',
  {
    id: text('id')
      .primaryKey()
      .$defaultFn(() => crypto.randomUUID()),
    studentId: text('student_id')
      .notNull()
      .references(() => students.id, { onDelete: 'cascade' }),
    enrollmentId: text('enrollment_id').references(
      () => studentEnrollments.id,
      { onDelete: 'set null' },
    ),
    fromStatus: studentStatusEnum('from_status'),
    toStatus: studentStatusEnum('to_status').notNull(),
    reason: text('reason'),
    effectiveDate: text('effective_date'),
    requestedById: text('requested_by_id').references(() => users.id, {
      onDelete: 'set null',
    }),
    approvedById: text('approved_by_id').references(() => users.id, {
      onDelete: 'set null',
    }),
    notes: text('notes'),
    createdAt: text('created_at')
      .$defaultFn(() => new Date().toISOString())
      .notNull(),
  },
  (t) => ({
    studentIdx: index('student_lifecycle_student_idx').on(t.studentId),
    toStatusIdx: index('student_lifecycle_to_status_idx').on(t.toStatus),
  }),
)

// ---------------------------------------------------------------------------
// Onboarding checklist
// ---------------------------------------------------------------------------
export const studentOnboardingItems = sqliteTable(
  'student_onboarding_items',
  {
    id: text('id')
      .primaryKey()
      .$defaultFn(() => crypto.randomUUID()),
    studentId: text('student_id')
      .notNull()
      .references(() => students.id, { onDelete: 'cascade' }),
    applicationId: text('application_id').references(
      () => admissionApplications.id,
      { onDelete: 'set null' },
    ),
    itemType: onboardingItemTypeEnum('item_type').notNull(),
    label: text('label').notNull(),
    status: onboardingItemStatusEnum('status').default('pending').notNull(),
    evidenceDocumentId: text('evidence_document_id').references(
      () => documents.id,
      { onDelete: 'set null' },
    ),
    verifiedById: text('verified_by_id').references(() => users.id, {
      onDelete: 'set null',
    }),
    completedAt: text('completed_at'),
    notes: text('notes'),
    createdAt: text('created_at')
      .$defaultFn(() => new Date().toISOString())
      .notNull(),
    updatedAt: text('updated_at')
      .$defaultFn(() => new Date().toISOString())
      .notNull(),
  },
  (t) => ({
    studentIdx: index('student_onboarding_student_idx').on(t.studentId),
    uniqueItem: uniqueIndex('student_onboarding_student_item_idx').on(
      t.studentId,
      t.itemType,
    ),
  }),
)

// ---------------------------------------------------------------------------
// ID cards (versioned)
// ---------------------------------------------------------------------------
export const idCards = sqliteTable(
  'id_cards',
  {
    id: text('id')
      .primaryKey()
      .$defaultFn(() => crypto.randomUUID()),
    cardNumber: text('card_number').notNull(),
    ownerType: idCardOwnerTypeEnum('owner_type').notNull(),
    studentId: text('student_id').references(() => students.id, {
      onDelete: 'cascade',
    }),
    parentId: text('parent_id').references(() => parents.id, {
      onDelete: 'cascade',
    }),
    version: integer('version').default(1).notNull(),
    documentId: text('document_id').references(() => documents.id, {
      onDelete: 'set null',
    }),
    status: idCardStatusEnum('status').default('requested').notNull(),
    issuedAt: text('issued_at'),
    expiresAt: text('expires_at'),
    printedAt: text('printed_at'),
    requestedById: text('requested_by_id').references(() => users.id, {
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
    cardNumberIdx: uniqueIndex('id_cards_number_idx').on(t.cardNumber),
    studentIdx: index('id_cards_student_idx').on(t.studentId),
    parentIdx: index('id_cards_parent_idx').on(t.parentId),
    statusIdx: index('id_cards_status_idx').on(t.status),
  }),
)
