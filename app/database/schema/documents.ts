/**
 * Staff document library (README §23, Phase 14B).
 *
 * Documents are R2 objects with D1 metadata. The table follows the v2
 * spec's polymorphic `owner_type` / `owner_id` design so the same
 * store can hold school-wide documents (owner_type 'school',
 * owner_id null) and staff-attached documents (owner_type 'staff',
 * owner_id = staff_profiles.id). Phase 14B ships the school-wide
 * library; per-staff attachment uses the same columns.
 *
 * Visibility controls who can read a document: 'staff' means any
 * authenticated staff member (admin/teacher); 'admin' restricts to
 * admins. Documents are never public — bytes are always served
 * through the authorized download endpoint.
 */
import {
  sqliteTable,
  text,
  integer,
  index,
  uniqueIndex,
} from 'drizzle-orm/sqlite-core'
import { users } from './core'
import { campuses } from './campus'
import {
  documentAccessActionEnum,
  documentAccessOutcomeEnum,
  documentConfidentialityEnum,
  documentConsentStatusEnum,
  documentEncryptionEnum,
  documentRetentionClassEnum,
  documentScanStatusEnum,
  documentStatusEnum,
  documentVisibilityEnum,
} from './enums'

export const documents = sqliteTable(
  'documents',
  {
    id: text('id')
      .primaryKey()
      .$defaultFn(() => crypto.randomUUID()),
    campusId: text('campus_id').references(() => campuses.id, {
      onDelete: 'restrict',
    }),
    ownerType: text('owner_type').notNull().default('school'),
    ownerId: text('owner_id'),
    objectKey: text('object_key').notNull(),
    fileName: text('file_name').notNull(),
    mimeType: text('mime_type'),
    sizeBytes: integer('size_bytes'),
    title: text('title').notNull(),
    description: text('description'),
    category: text('category'),
    visibility: documentVisibilityEnum('visibility')
      .default('staff')
      .notNull(),
    // Document lifecycle (requirements §7). Existing rows default to
    // internal/approved so the pre-existing library keeps working.
    confidentialityLevel: documentConfidentialityEnum('confidentiality_level')
      .default('internal')
      .notNull(),
    status: documentStatusEnum('status').default('approved').notNull(),
    version: integer('version').default(1).notNull(),
    /** Previous version this row supersedes (application-level linkage). */
    replacesDocumentId: text('replaces_document_id'),
    approvedById: text('approved_by_id').references(() => users.id, {
      onDelete: 'set null',
    }),
    approvedAt: text('approved_at'),
    rejectionReason: text('rejection_reason'),
    /** Licence/contract/ID expiry; drives renewal alerts. */
    expiresAt: text('expires_at'),
    /** Set once the scheduled job has alerted the uploader/admins. */
    expiryNotifiedAt: text('expiry_notified_at'),
    submittedAt: text('submitted_at'),
    // -----------------------------------------------------------------
    // Security & retention (requirements §7, Phase 7)
    // -----------------------------------------------------------------
    /** SHA-256 of the stored bytes; also drives duplicate detection. */
    contentHash: text('content_hash'),
    /** Upload scan gate; only `clean` documents are downloadable. */
    scanStatus: documentScanStatusEnum('scan_status')
      .default('clean')
      .notNull(),
    scanEngine: text('scan_engine'),
    scanDetail: text('scan_detail'),
    scannedAt: text('scanned_at'),
    /** At-rest protection for the R2 object (restricted levels encrypt). */
    encryption: documentEncryptionEnum('encryption')
      .default('none')
      .notNull(),
    retentionClass: documentRetentionClassEnum('retention_class')
      .default('standard')
      .notNull(),
    /** Absolute keep-until date; null while the class is permanent. */
    retainUntil: text('retain_until'),
    legalHold: integer('legal_hold', { mode: 'boolean' })
      .default(false)
      .notNull(),
    legalHoldReason: text('legal_hold_reason'),
    /** Shared-approval request opened for confidential/restricted docs. */
    approvalRequestId: text('approval_request_id'),
    /** Set when the scheduled/manual secure purge removed the bytes. */
    purgedAt: text('purged_at'),
    createdById: text('created_by_id').references(() => users.id, {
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
    ownerIdx: index('documents_owner_idx').on(t.ownerType, t.ownerId),
    visibilityIdx: index('documents_visibility_idx').on(t.visibility),
    categoryIdx: index('documents_category_idx').on(t.category),
    statusIdx: index('documents_status_idx').on(t.status),
    confidentialityIdx: index('documents_confidentiality_idx').on(
      t.confidentialityLevel,
    ),
    contentHashIdx: index('documents_content_hash_idx').on(t.contentHash),
    scanStatusIdx: index('documents_scan_status_idx').on(t.scanStatus),
    retainUntilIdx: index('documents_retain_until_idx').on(t.retainUntil),
  }),
)

// ---------------------------------------------------------------------------
// Immutable version ledger (Phase 7).
//
// Every uploaded byte-set gets exactly one row. Rows are append-only: the
// migration installs triggers that reject UPDATE (and DELETE while the
// parent document still exists). `documents.version` is the current
// pointer; history is read from here, never rewritten.
// ---------------------------------------------------------------------------
export const documentVersions = sqliteTable(
  'document_versions',
  {
    id: text('id')
      .primaryKey()
      .$defaultFn(() => crypto.randomUUID()),
    documentId: text('document_id')
      .notNull()
      .references(() => documents.id, { onDelete: 'cascade' }),
    version: integer('version').notNull(),
    objectKey: text('object_key').notNull(),
    fileName: text('file_name').notNull(),
    mimeType: text('mime_type'),
    sizeBytes: integer('size_bytes'),
    contentHash: text('content_hash'),
    scanStatus: documentScanStatusEnum('scan_status')
      .default('clean')
      .notNull(),
    encryption: documentEncryptionEnum('encryption')
      .default('none')
      .notNull(),
    uploadedById: text('uploaded_by_id').references(() => users.id, {
      onDelete: 'set null',
    }),
    createdAt: text('created_at')
      .$defaultFn(() => new Date().toISOString())
      .notNull(),
  },
  (t) => ({
    documentVersionIdx: uniqueIndex(
      'document_versions_document_version_idx',
    ).on(t.documentId, t.version),
    contentHashIdx: index('document_versions_content_hash_idx').on(
      t.contentHash,
    ),
  }),
)

// ---------------------------------------------------------------------------
// Access audit trail (Phase 7) — every view/download and every denial.
//
// `documentId` is nullable + `ON DELETE SET NULL` so the trail survives a
// metadata delete; `documentTitle` keeps the human-readable reference.
// ---------------------------------------------------------------------------
export const documentAccessLogs = sqliteTable(
  'document_access_logs',
  {
    id: text('id')
      .primaryKey()
      .$defaultFn(() => crypto.randomUUID()),
    documentId: text('document_id').references(() => documents.id, {
      onDelete: 'set null',
    }),
    documentTitle: text('document_title'),
    userId: text('user_id').references(() => users.id, {
      onDelete: 'set null',
    }),
    action: documentAccessActionEnum('action').notNull(),
    outcome: documentAccessOutcomeEnum('outcome')
      .default('allowed')
      .notNull(),
    /** Salted hash of the caller IP — never the raw address. */
    ipHash: text('ip_hash'),
    userAgent: text('user_agent'),
    detail: text('detail'),
    createdAt: text('created_at')
      .$defaultFn(() => new Date().toISOString())
      .notNull(),
  },
  (t) => ({
    documentIdx: index('document_access_logs_document_idx').on(
      t.documentId,
      t.createdAt,
    ),
    userIdx: index('document_access_logs_user_idx').on(t.userId, t.createdAt),
    actionIdx: index('document_access_logs_action_idx').on(t.action),
  }),
)

// ---------------------------------------------------------------------------
// Guardian consent (Phase 7) — required before student medical records can
// be downloaded by non-admin staff.
// ---------------------------------------------------------------------------
export const documentConsents = sqliteTable(
  'document_consents',
  {
    id: text('id')
      .primaryKey()
      .$defaultFn(() => crypto.randomUUID()),
    documentId: text('document_id')
      .notNull()
      .references(() => documents.id, { onDelete: 'cascade' }),
    ownerType: text('owner_type').notNull().default('student'),
    ownerId: text('owner_id').notNull(),
    guardianUserId: text('guardian_user_id').references(() => users.id, {
      onDelete: 'set null',
    }),
    consentType: text('consent_type').notNull().default('document_access'),
    status: documentConsentStatusEnum('status').default('granted').notNull(),
    grantedAt: text('granted_at'),
    revokedAt: text('revoked_at'),
    expiresAt: text('expires_at'),
    createdById: text('created_by_id').references(() => users.id, {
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
    documentGuardianIdx: index('document_consents_document_guardian_idx').on(
      t.documentId,
      t.guardianUserId,
    ),
    ownerIdx: index('document_consents_owner_idx').on(t.ownerType, t.ownerId),
  }),
)

// ---------------------------------------------------------------------------
// Purge log (Phase 7) — proves which bytes were destroyed and why.
// ---------------------------------------------------------------------------
export const documentPurges = sqliteTable(
  'document_purges',
  {
    id: text('id')
      .primaryKey()
      .$defaultFn(() => crypto.randomUUID()),
    documentId: text('document_id').notNull(),
    documentTitle: text('document_title'),
    objectKeys: text('object_keys').notNull(),
    reason: text('reason').notNull(),
    purgedById: text('purged_by_id').references(() => users.id, {
      onDelete: 'set null',
    }),
    purgedAt: text('purged_at').notNull(),
    createdAt: text('created_at')
      .$defaultFn(() => new Date().toISOString())
      .notNull(),
  },
  (t) => ({
    documentIdx: index('document_purges_document_idx').on(t.documentId),
    purgedAtIdx: index('document_purges_purged_at_idx').on(t.purgedAt),
  }),
)
