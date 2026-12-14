/**
 * Documents module schemas (Phase 14B).
 *
 * The file bytes are not part of these schemas — the multipart route
 * reads and validates them through `readUpload(event, 'school_document')`
 * and passes objectKey/fileName/mimeType into the create payload.
 */
import { z } from 'zod'
import { paginationQuerySchema, uuidSchema } from './common'

export const documentVisibilitySchema = z.enum(['staff', 'admin'])
export type DocumentVisibility = z.infer<typeof documentVisibilitySchema>

export const documentOwnerTypeSchema = z.enum(['school', 'staff', 'student'])
export type DocumentOwnerType = z.infer<typeof documentOwnerTypeSchema>

// Requirements §7.1 — four confidentiality levels.
export const documentConfidentialitySchema = z.enum([
  'public',
  'internal',
  'restricted',
  'confidential',
])
export type DocumentConfidentiality = z.infer<
  typeof documentConfidentialitySchema
>

// Requirements §7.2 — lifecycle statuses.
export const documentStatusSchema = z.enum([
  'draft',
  'submitted',
  'under_review',
  'approved',
  'rejected',
  'published',
  'archived',
  'expired',
])
export type DocumentStatus = z.infer<typeof documentStatusSchema>

// Create payload (metadata only; bytes handled by the route).
export const documentCreateSchema = z.object({
  title: z.string().trim().min(1).max(255),
  description: z.string().trim().max(5000).nullable().optional(),
  category: z.string().trim().max(100).nullable().optional(),
  visibility: documentVisibilitySchema.default('staff'),
  confidentialityLevel: documentConfidentialitySchema.default('internal'),
  ownerType: documentOwnerTypeSchema.default('school'),
  ownerId: uuidSchema.nullable().optional(),
  expiresAt: z.string().datetime().nullable().optional(),
  replacesDocumentId: uuidSchema.nullable().optional(),
  objectKey: z.string().min(1).max(500),
  fileName: z.string().min(1).max(255),
  mimeType: z.string().max(255),
  sizeBytes: z.number().int().min(0),
})
export type DocumentCreate = z.infer<typeof documentCreateSchema>

// Partial update of editable metadata (object bytes never change via PUT;
// replace a file by deleting and re-uploading as a new version).
export const documentUpdateSchema = z
  .object({
    title: z.string().trim().min(1).max(255),
    description: z.string().trim().max(5000).nullable(),
    category: z.string().trim().max(100).nullable(),
    visibility: documentVisibilitySchema,
    confidentialityLevel: documentConfidentialitySchema,
    expiresAt: z.string().datetime().nullable(),
  })
  .partial()
  .refine((d) => Object.keys(d).length > 0, {
    message: 'At least one field must be provided.',
  })
export type DocumentUpdate = z.infer<typeof documentUpdateSchema>

export const documentListQuerySchema = paginationQuerySchema.extend({
  ownerType: documentOwnerTypeSchema.optional(),
  ownerId: uuidSchema.optional(),
  category: z.string().trim().max(100).optional(),
  visibility: documentVisibilitySchema.optional(),
  confidentialityLevel: documentConfidentialitySchema.optional(),
  status: documentStatusSchema.optional(),
})
export type DocumentListQuery = z.infer<typeof documentListQuerySchema>

// Lifecycle transitions (§7.2). Submit = uploader sends for review.
export const documentSubmitSchema = z.object({}).default({})
export type DocumentSubmit = z.infer<typeof documentSubmitSchema>

export const documentApproveSchema = z.object({
  publish: z.coerce.boolean().optional().default(false),
})
export type DocumentApprove = z.infer<typeof documentApproveSchema>

export const documentRejectSchema = z.object({
  reason: z.string().trim().min(1).max(2000),
})
export type DocumentReject = z.infer<typeof documentRejectSchema>

export const documentArchiveSchema = z.object({}).default({})
export type DocumentArchive = z.infer<typeof documentArchiveSchema>

// ---------------------------------------------------------------------------
// Phase 7 — security, retention and consent
// ---------------------------------------------------------------------------

export const documentScanStatusSchema = z.enum([
  'pending',
  'clean',
  'infected',
  'failed',
])
export type DocumentScanStatusValue = z.infer<typeof documentScanStatusSchema>

export const documentRetentionClassSchema = z.enum([
  'standard',
  'academic',
  'financial',
  'medical',
  'permanent',
])
export type DocumentRetentionClassValue = z.infer<
  typeof documentRetentionClassSchema
>

/** Retention/legal-hold controls (documents.retention.manage). */
export const documentRetentionUpdateSchema = z
  .object({
    retentionClass: documentRetentionClassSchema,
    /** Explicit override; omit to derive from the class + upload date. */
    retainUntil: z.string().datetime().nullable(),
    legalHold: z.boolean(),
    legalHoldReason: z.string().trim().max(500).nullable(),
  })
  .partial()
  .refine((value) => Object.keys(value).length > 0, {
    message: 'At least one retention field must be provided.',
  })
  .refine(
    (value) =>
      value.legalHold !== true ||
      (typeof value.legalHoldReason === 'string' &&
        value.legalHoldReason.trim().length > 0),
    {
      message: 'A legal hold requires a reason.',
      path: ['legalHoldReason'],
    },
  )
export type DocumentRetentionUpdate = z.infer<
  typeof documentRetentionUpdateSchema
>

/** Grant or revoke guardian consent for a sensitive document. */
export const documentConsentSchema = z.object({
  status: z.enum(['granted', 'revoked']),
  /** Defaults to the document owner (student) when omitted. */
  ownerId: uuidSchema.optional(),
  guardianUserId: uuidSchema.optional(),
  consentType: z.string().trim().max(100).optional(),
  expiresAt: z.string().datetime().nullable().optional(),
})
export type DocumentConsentInput = z.infer<typeof documentConsentSchema>

/** Signed download links live at most one hour. */
export const documentSignedUrlSchema = z.object({
  ttlSeconds: z.coerce.number().int().min(30).max(3600).optional(),
})
export type DocumentSignedUrlInput = z.infer<typeof documentSignedUrlSchema>

/** Access-log window for the security panel. */
export const documentAccessLogQuerySchema = z.object({
  limit: z.coerce.number().int().min(1).max(200).optional(),
})
export type DocumentAccessLogQuery = z.infer<
  typeof documentAccessLogQuerySchema
>

/** Optional signed token supplied to the download endpoint. */
export const documentDownloadQuerySchema = z.object({
  token: z.string().min(1).max(4000).optional(),
})
export type DocumentDownloadQuery = z.infer<
  typeof documentDownloadQuerySchema
>
