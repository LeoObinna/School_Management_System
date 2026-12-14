/**
 * Staff document library services (README §23, Phase 14B) plus the
 * document lifecycle from requirements §7: four confidentiality
 * levels, lifecycle statuses, version linkage and a two-person
 * approval trail.
 *
 * Documents are R2 objects with D1 metadata. Admins see everything;
 * other staff only see approved/published documents whose legacy
 * visibility is 'staff' and whose confidentiality is public/internal.
 * Bytes are always served through the authorized download endpoint.
 */
import {
  and,
  asc,
  desc,
  eq,
  gte,
  inArray,
  isNotNull,
  isNull,
  like,
  lt,
  lte,
  or,
  type SQL,
} from 'drizzle-orm'
import {
  documentAccessLogs,
  documentConsents,
  documentVersions,
  documents,
  notifications,
  users,
} from '../../database/schema'
import { DOCUMENT_EXPIRY_WARNING_DAYS } from '../../shared/utils/document-categories'
import {
  DOCUMENT_SCAN_ENGINE,
  canDownloadDocumentCategory,
  computeRetainUntil,
  consentGateApplies,
  defaultRetentionClass,
  isConsentActive,
  scanAllowsDownload,
  scanDocumentBytes,
  type DocumentRetentionClassValue,
  type DocumentScanResult,
} from '../../shared/utils/document-security-policy'
import type {
  DocumentApprove,
  DocumentConsentInput,
  DocumentCreate,
  DocumentListQuery,
  DocumentReject,
  DocumentRetentionUpdate,
  DocumentUpdate,
} from '../../shared/schemas'
import type {
  DocumentAccess,
  DocumentAccessAction,
  DocumentAccessLogEntry,
  DocumentAccessOutcome,
  DocumentConsent,
  DocumentEncryption,
  DocumentListItem,
  DocumentVersion,
} from '../../shared/types'
import { smsConflict, smsForbidden, smsNotFound } from '../utils/http-errors'
import type { ActorProfile } from '../utils/auth/actor'
import type { SmsDb } from '../utils/pagination'
import { toJsonModel } from '../utils/serialize'
import {
  decryptDocumentBytes,
  encryptDocumentBytes,
  sha256Hex,
} from '../utils/documents/crypto'

async function db(): Promise<SmsDb> {
  return (await import('../utils/db')).db
}

const READER_STATUSES = ['approved', 'published'] as const
const READER_LEVELS = ['public', 'internal'] as const

function listSelect(client: SmsDb) {
  return client
    .select({
      document: documents,
      createdByName: users.name,
    })
    .from(documents)
    .leftJoin(users, eq(documents.createdById, users.id))
}

function visibilityWhere(actor: ActorProfile): SQL | undefined {
  // Admins bypass the reader filter.
  if (actor.isAdmin) return undefined
  // Legacy `visibility` is retained so pre-existing admin-only rows do
  // not become readable when the lifecycle columns default to internal.
  return and(
    eq(documents.visibility, 'staff'),
    inArray(documents.confidentialityLevel, [...READER_LEVELS]),
    inArray(documents.status, [...READER_STATUSES]),
  )
}

export async function listDocuments(
  query: DocumentListQuery,
  actor: ActorProfile,
): Promise<{ data: DocumentListItem[] }> {
  const client = await db()
  const where: SQL[] = []

  const vis = visibilityWhere(actor)
  if (vis) where.push(vis)

  if (query.ownerType) where.push(eq(documents.ownerType, query.ownerType))
  if (query.ownerId) where.push(eq(documents.ownerId, query.ownerId))
  if (query.category) where.push(eq(documents.category, query.category))
  if (query.visibility) {
    if (!actor.isAdmin && query.visibility === 'admin') {
      return { data: [] }
    }
    where.push(eq(documents.visibility, query.visibility))
  }
  if (query.status) {
    if (
      !actor.isAdmin &&
      !(READER_STATUSES as readonly string[]).includes(query.status)
    ) {
      return { data: [] }
    }
    where.push(eq(documents.status, query.status))
  }
  if (query.confidentialityLevel) {
    if (
      !actor.isAdmin &&
      !(READER_LEVELS as readonly string[]).includes(query.confidentialityLevel)
    ) {
      return { data: [] }
    }
    where.push(
      eq(documents.confidentialityLevel, query.confidentialityLevel),
    )
  }
  if (query.search) {
    const term = `%${query.search}%`
    where.push(
      or(like(documents.title, term), like(documents.description, term))!,
    )
  }

  const rows = await listSelect(client)
    .where(where.length ? and(...where) : undefined)
    .orderBy(desc(documents.createdAt), asc(documents.title))

  return {
    data: rows.map((row) =>
      toJsonModel<DocumentListItem>({
        ...row.document,
        createdByName: row.createdByName,
      }),
    ),
  }
}

export async function getDocumentForActor(
  id: string,
  actor: ActorProfile,
): Promise<DocumentAccess> {
  const client = await db()
  const [row] = await listSelect(client)
    .where(eq(documents.id, id))
    .limit(1)
  if (!row) {
    throw smsNotFound('Document not found.')
  }
  if (!actor.isAdmin) {
    const readable =
      row.document.visibility === 'staff' &&
      (READER_LEVELS as readonly string[]).includes(
        row.document.confidentialityLevel,
      ) &&
      (READER_STATUSES as readonly string[]).includes(row.document.status)
    if (!readable) {
      // Surface as 404 (not 403) to avoid leaking existence.
      throw smsNotFound('Document not found.')
    }
  }
  return {
    document: toJsonModel(row.document),
    objectKey: row.document.objectKey,
  }
}

/**
 * Security metadata computed by the upload route before persistence.
 * Kept separate from `DocumentCreate` so client-supplied metadata can
 * never masquerade as a scan result or an encryption marker.
 */
export interface DocumentSecurityMeta {
  contentHash: string
  scanStatus: DocumentScanResult['status']
  scanEngine: string
  scanDetail: string | null
  encryption: DocumentEncryption
  retentionClass: DocumentRetentionClassValue
  retainUntil: string | null
}

export interface UploadSecurityResult extends DocumentSecurityMeta {
  /** Bytes to hand to R2 (encrypted when the level requires it). */
  storedBytes: Uint8Array
  scan: DocumentScanResult
}

/**
 * Runs the upload gate: deterministic malware/content scan, SHA-256
 * hashing, retention derivation and at-rest encryption for restricted
 * and confidential documents. Nothing is persisted here.
 */
export async function evaluateUploadSecurity(input: {
  bytes: Uint8Array
  category: string | null | undefined
  confidentialityLevel: 'public' | 'internal' | 'restricted' | 'confidential'
  keyMaterial: string
  nowIso?: string
}): Promise<UploadSecurityResult> {
  const now = input.nowIso ?? new Date().toISOString()
  const scan = scanDocumentBytes(input.bytes)
  const contentHash = await sha256Hex(input.bytes)
  const encrypt =
    input.confidentialityLevel === 'restricted' ||
    input.confidentialityLevel === 'confidential'
  const storedBytes = encrypt
    ? await encryptDocumentBytes(input.bytes, input.keyMaterial)
    : input.bytes
  const retentionClass = defaultRetentionClass(input.category)
  return {
    contentHash,
    scanStatus: scan.status,
    scanEngine: scan.engine || DOCUMENT_SCAN_ENGINE,
    scanDetail: scan.detail,
    encryption: encrypt ? 'aes_gcm' : 'none',
    retentionClass,
    retainUntil: computeRetainUntil(retentionClass, now),
    storedBytes,
    scan,
  }
}

/** Reverses at-rest encryption when serving bytes. */
export async function decryptDocumentObject(
  bytes: Uint8Array,
  encryption: DocumentEncryption,
  keyMaterial: string,
): Promise<Uint8Array> {
  if (encryption === 'none') return bytes
  return decryptDocumentBytes(bytes, keyMaterial)
}

/** Prior upload with identical bytes (duplicate detection). */
export async function findDuplicateDocument(
  contentHash: string,
  excludeDocumentId?: string,
): Promise<{ id: string; title: string; version: number } | null> {
  const client = await db()
  const rows = await client
    .select({
      id: documents.id,
      title: documents.title,
      version: documents.version,
    })
    .from(documents)
    .where(
      and(
        eq(documents.contentHash, contentHash),
        isNull(documents.purgedAt),
      ),
    )
    .limit(5)
  const match = rows.find((row) => row.id !== excludeDocumentId)
  return match ?? null
}

/**
 * Download gate: category role authorization, scan status and purge
 * state. Throws 403/404 before any bytes are read.
 */
export function assertDocumentDownloadAllowed(
  document: DocumentListItem | DocumentAccess['document'],
  roles: readonly string[],
): void {
  if (document.purgedAt) {
    throw smsNotFound('Document content has been purged.')
  }
  if (!scanAllowsDownload(document.scanStatus)) {
    throw smsForbidden(
      'This document has not passed the security scan and cannot be downloaded.',
    )
  }
  if (!canDownloadDocumentCategory(document.category, roles)) {
    throw smsForbidden(
      'Your role cannot access documents in this category.',
    )
  }
}

/**
 * Consent gate for student-owned medical records: at least one active
 * guardian consent must exist. Admins bypass; other categories and
 * school/staff-owned documents are unaffected.
 */
export async function assertDownloadConsent(
  document: DocumentListItem | DocumentAccess['document'],
  actor: ActorProfile,
): Promise<void> {
  if (actor.isAdmin) return
  if (!consentGateApplies(document.category, document.ownerType)) return
  const client = await db()
  const rows = await client
    .select({
      status: documentConsents.status,
      expiresAt: documentConsents.expiresAt,
    })
    .from(documentConsents)
    .where(eq(documentConsents.documentId, document.id))
  const nowIso = new Date().toISOString()
  const active = rows.some((row) =>
    isConsentActive(
      {
        status: row.status as 'granted' | 'revoked',
        expiresAt: row.expiresAt,
      },
      nowIso,
    ),
  )
  if (!active) {
    throw smsForbidden(
      'Guardian consent is required before this medical record can be downloaded.',
    )
  }
}

export interface DocumentAccessLogInput {
  documentId: string | null
  documentTitle?: string | null
  userId: string | null
  action: DocumentAccessAction
  outcome?: DocumentAccessOutcome
  ipHash?: string | null
  userAgent?: string | null
  detail?: string | null
}

/** Appends one immutable access-audit row. */
export async function recordDocumentAccess(
  input: DocumentAccessLogInput,
  clientOverride?: SmsDb,
): Promise<void> {
  const client = clientOverride ?? (await db())
  await client.insert(documentAccessLogs).values({
    documentId: input.documentId,
    documentTitle: input.documentTitle ?? null,
    userId: input.userId,
    action: input.action,
    outcome: input.outcome ?? 'allowed',
    ipHash: input.ipHash ?? null,
    userAgent: input.userAgent?.slice(0, 300) ?? null,
    detail: input.detail?.slice(0, 500) ?? null,
  })
}

/** Version history, newest first. */
export async function listDocumentVersions(
  documentId: string,
  actor: ActorProfile,
): Promise<DocumentVersion[]> {
  await getDocumentForActor(documentId, actor)
  const client = await db()
  const rows = await client
    .select({ version: documentVersions, uploadedByName: users.name })
    .from(documentVersions)
    .leftJoin(users, eq(documentVersions.uploadedById, users.id))
    .where(eq(documentVersions.documentId, documentId))
    .orderBy(desc(documentVersions.version))
  return rows.map((row) =>
    toJsonModel<DocumentVersion>({
      ...row.version,
      uploadedByName: row.uploadedByName,
    }),
  )
}

/** Access trail for a document (retention/security reviewers only). */
export async function listDocumentAccessLogs(
  documentId: string,
  limit = 100,
): Promise<DocumentAccessLogEntry[]> {
  const client = await db()
  const rows = await client
    .select({ entry: documentAccessLogs, userName: users.name })
    .from(documentAccessLogs)
    .leftJoin(users, eq(documentAccessLogs.userId, users.id))
    .where(eq(documentAccessLogs.documentId, documentId))
    .orderBy(desc(documentAccessLogs.createdAt))
    .limit(Math.min(Math.max(limit, 1), 200))
  return rows.map((row) =>
    toJsonModel<DocumentAccessLogEntry>({
      ...row.entry,
      userName: row.userName,
    }),
  )
}

export async function createDocument(
  input: DocumentCreate,
  actor: ActorProfile,
  security?: DocumentSecurityMeta,
): Promise<DocumentListItem> {
  const client = await db()
  if (!actor.isAdmin) {
    throw smsForbidden()
  }
  const now = new Date().toISOString()
  const retentionClass =
    security?.retentionClass ?? defaultRetentionClass(input.category)
  const [created] = await client
    .insert(documents)
    .values({
      title: input.title,
      description: input.description ?? null,
      category: input.category ?? null,
      visibility: input.visibility,
      confidentialityLevel: input.confidentialityLevel,
      status: 'draft',
      version: 1,
      replacesDocumentId: input.replacesDocumentId ?? null,
      expiresAt: input.expiresAt ?? null,
      ownerType: input.ownerType,
      ownerId: input.ownerId ?? null,
      objectKey: input.objectKey,
      fileName: input.fileName,
      mimeType: input.mimeType,
      sizeBytes: input.sizeBytes,
      contentHash: security?.contentHash ?? null,
      scanStatus: security?.scanStatus ?? 'clean',
      scanEngine: security?.scanEngine ?? null,
      scanDetail: security?.scanDetail ?? null,
      scannedAt: security ? now : null,
      encryption: security?.encryption ?? 'none',
      retentionClass,
      retainUntil:
        security?.retainUntil ?? computeRetainUntil(retentionClass, now),
      createdById: actor.userId,
    })
    .returning({ id: documents.id })
  if (!created) {
    throw smsNotFound('Document could not be saved.')
  }
  await client.insert(documentVersions).values({
    documentId: created.id,
    version: 1,
    objectKey: input.objectKey,
    fileName: input.fileName,
    mimeType: input.mimeType,
    sizeBytes: input.sizeBytes,
    contentHash: security?.contentHash ?? null,
    scanStatus: security?.scanStatus ?? 'clean',
    encryption: security?.encryption ?? 'none',
    uploadedById: actor.userId,
  })
  await recordDocumentAccess(
    {
      documentId: created.id,
      documentTitle: input.title,
      userId: actor.userId,
      action: 'upload',
      detail: security ? `scan=${security.scanStatus}` : null,
    },
    client,
  )
  const [row] = await listSelect(client)
    .where(eq(documents.id, created.id))
    .limit(1)
  return toJsonModel<DocumentListItem>({
    ...row!.document,
    createdByName: row!.createdByName,
  })
}

export async function updateDocument(
  id: string,
  input: DocumentUpdate,
  actor: ActorProfile,
): Promise<DocumentListItem> {
  const client = await db()
  if (!actor.isAdmin) {
    throw smsForbidden()
  }
  const [existing] = await listSelect(client)
    .where(eq(documents.id, id))
    .limit(1)
  if (!existing) {
    throw smsNotFound('Document not found.')
  }
  const values: Record<string, unknown> = {}
  if (input.title !== undefined) values.title = input.title
  if (input.description !== undefined) values.description = input.description
  if (input.category !== undefined) values.category = input.category
  if (input.visibility !== undefined) values.visibility = input.visibility
  if (input.confidentialityLevel !== undefined) {
    values.confidentialityLevel = input.confidentialityLevel
  }
  if (input.expiresAt !== undefined) values.expiresAt = input.expiresAt
  values.updatedAt = new Date().toISOString()

  await client
    .update(documents)
    .set(values)
    .where(eq(documents.id, id))

  const [row] = await listSelect(client)
    .where(eq(documents.id, id))
    .limit(1)
  return toJsonModel<DocumentListItem>({
    ...row!.document,
    createdByName: row!.createdByName,
  })
}

/**
 * Deletes metadata; caller purges the returned R2 object key. A legal
 * hold blocks deletion (retention must be released first).
 */
export async function deleteDocument(
  id: string,
  actor: ActorProfile,
): Promise<string> {
  const client = await db()
  if (!actor.isAdmin) {
    throw smsForbidden()
  }
  const [row] = await client
    .delete(documents)
    .where(and(eq(documents.id, id), eq(documents.legalHold, false)))
    .returning({ objectKey: documents.objectKey })
  if (!row) {
    throw smsNotFound('Document not found or is on legal hold.')
  }
  return row.objectKey
}

// ---------------------------------------------------------------------------
// Lifecycle transitions (§7.2)
// ---------------------------------------------------------------------------

async function reload(id: string): Promise<DocumentListItem> {
  const client = await db()
  const [row] = await listSelect(client)
    .where(eq(documents.id, id))
    .limit(1)
  if (!row) throw smsNotFound('Document not found.')
  return toJsonModel<DocumentListItem>({
    ...row.document,
    createdByName: row.createdByName,
  })
}

/** Uploader sends a draft/rejected document for review. */
export async function submitDocument(
  id: string,
  actor: ActorProfile,
): Promise<DocumentListItem> {
  const client = await db()
  const [existing] = await client
    .select()
    .from(documents)
    .where(eq(documents.id, id))
    .limit(1)
  if (!existing) throw smsNotFound('Document not found.')
  if (!actor.isAdmin && existing.createdById !== actor.userId) {
    throw smsForbidden()
  }
  const now = new Date().toISOString()
  await client
    .update(documents)
    .set({
      status: 'submitted',
      submittedAt: now,
      updatedAt: now,
    })
    .where(eq(documents.id, id))

  // Restricted/confidential documents move through the shared approval
  // trail (second person, never the uploader).
  const needsSecondPerson =
    existing.confidentialityLevel === 'restricted' ||
    existing.confidentialityLevel === 'confidential'
  if (needsSecondPerson) {
    const approval = await openDocumentApproval(
      existing.id,
      existing.version,
      existing.contentHash,
      existing.confidentialityLevel,
      actor.userId,
    )
    await client
      .update(documents)
      .set({ approvalRequestId: approval.id, updatedAt: now })
      .where(eq(documents.id, id))
  }
  await recordDocumentAccess(
    {
      documentId: id,
      documentTitle: existing.title,
      userId: actor.userId,
      action: 'submit',
    },
    client,
  )
  return reload(id)
}

/**
 * Opens (or returns) the pending shared-approval request for a document.
 * Restricted documents are decided by an admin; confidential documents
 * by the owner — both roles already hold `documents.approve`.
 */
async function openDocumentApproval(
  documentId: string,
  version: number,
  contentHash: string | null,
  confidentialityLevel: string,
  requestedBy: string,
): Promise<{ id: string; payloadHash: string }> {
  const { createApprovalRequest, findApprovalRequestFor } = await import(
    './approvals'
  )
  const existingRequest = await findApprovalRequestFor('document', documentId)
  if (existingRequest && existingRequest.request.status === 'pending') {
    return {
      id: existingRequest.request.id,
      payloadHash: existingRequest.request.payloadHash,
    }
  }
  if (existingRequest && existingRequest.request.status === 'approved') {
    return {
      id: existingRequest.request.id,
      payloadHash: existingRequest.request.payloadHash,
    }
  }
  return createApprovalRequest(
    {
      resourceType: 'document',
      resourceId: documentId,
      requestKind: 'document_approval',
      payload: { documentId, version, contentHash },
      approverRoleSlugs:
        confidentialityLevel === 'confidential' ? ['owner'] : ['admin'],
    },
    requestedBy,
  )
}

/**
 * Approver publishes or approves a document. Restricted/confidential
 * documents require the shared approval request to be approved first;
 * a direct call opens the request instead of bypassing the second person.
 */
export async function approveDocument(
  id: string,
  input: DocumentApprove,
  actor: ActorProfile,
): Promise<DocumentListItem> {
  const client = await db()
  const [existing] = await client
    .select()
    .from(documents)
    .where(eq(documents.id, id))
    .limit(1)
  if (!existing) throw smsNotFound('Document not found.')
  const needsSecondPerson =
    existing.confidentialityLevel === 'restricted' ||
    existing.confidentialityLevel === 'confidential'
  if (needsSecondPerson) {
    if (existing.createdById === actor.userId) {
      throw smsForbidden(
        'Restricted and confidential documents must be approved by a second person.',
      )
    }
    const { findApprovalRequestFor } = await import('./approvals')
    const request = await findApprovalRequestFor('document', id)
    if (!request || request.request.status !== 'approved') {
      if (request && request.request.status === 'pending') {
        throw smsConflict(
          'This document is awaiting a decision in the approvals inbox.',
        )
      }
      await openDocumentApproval(
        existing.id,
        existing.version,
        existing.contentHash,
        existing.confidentialityLevel,
        actor.userId,
      )
      throw smsConflict(
        'A second-person approval request has been opened. Decide it in the approvals inbox.',
      )
    }
  }
  const now = new Date().toISOString()
  await client
    .update(documents)
    .set({
      status: input.publish ? 'published' : 'approved',
      approvedById: actor.userId,
      approvedAt: now,
      rejectionReason: null,
      updatedAt: now,
    })
    .where(eq(documents.id, id))
  await recordDocumentAccess(
    {
      documentId: id,
      documentTitle: existing.title,
      userId: actor.userId,
      action: 'approve',
      detail: input.publish ? 'published' : 'approved',
    },
    client,
  )
  return reload(id)
}

/** Approver rejects with a reason; the uploader is notified by the route. */
export async function rejectDocument(
  id: string,
  input: DocumentReject,
  actor: ActorProfile,
): Promise<DocumentListItem> {
  const client = await db()
  const [existing] = await client
    .select({ id: documents.id, title: documents.title })
    .from(documents)
    .where(eq(documents.id, id))
    .limit(1)
  if (!existing) throw smsNotFound('Document not found.')
  await client
    .update(documents)
    .set({
      status: 'rejected',
      rejectionReason: input.reason,
      approvedById: actor.userId,
      approvedAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    })
    .where(eq(documents.id, id))
  await recordDocumentAccess(
    {
      documentId: id,
      documentTitle: existing.title,
      userId: actor.userId,
      action: 'reject',
      detail: input.reason.slice(0, 500),
    },
    client,
  )
  return reload(id)
}

/**
 * Creates the next version of an existing document as a new row. The
 * previous row is retained (never overwritten), satisfying §7.1 rule 4,
 * and the immutable version ledger receives one append-only row.
 */
export async function createDocumentVersion(
  sourceId: string,
  input: DocumentCreate,
  actor: ActorProfile,
  security?: DocumentSecurityMeta,
): Promise<DocumentListItem> {
  const client = await db()
  const [source] = await client
    .select()
    .from(documents)
    .where(eq(documents.id, sourceId))
    .limit(1)
  if (!source) throw smsNotFound('Document not found.')
  if (!actor.isAdmin && source.createdById !== actor.userId) {
    throw smsForbidden()
  }
  const now = new Date().toISOString()
  const nextVersion = source.version + 1
  const retentionClass =
    security?.retentionClass ?? source.retentionClass
  const [created] = await client
    .insert(documents)
    .values({
      title: input.title,
      description: input.description ?? source.description,
      category: input.category ?? source.category,
      visibility: input.visibility ?? source.visibility,
      confidentialityLevel:
        input.confidentialityLevel ?? source.confidentialityLevel,
      status: 'draft',
      version: nextVersion,
      replacesDocumentId: source.id,
      expiresAt: input.expiresAt ?? source.expiresAt,
      ownerType: source.ownerType,
      ownerId: source.ownerId,
      objectKey: input.objectKey,
      fileName: input.fileName,
      mimeType: input.mimeType,
      sizeBytes: input.sizeBytes,
      contentHash: security?.contentHash ?? null,
      scanStatus: security?.scanStatus ?? 'clean',
      scanEngine: security?.scanEngine ?? null,
      scanDetail: security?.scanDetail ?? null,
      scannedAt: security ? now : null,
      encryption: security?.encryption ?? 'none',
      retentionClass,
      retainUntil:
        security?.retainUntil ?? computeRetainUntil(retentionClass, now),
      createdById: actor.userId,
    })
    .returning({ id: documents.id })
  if (!created) throw smsNotFound('Document version could not be saved.')
  await client.insert(documentVersions).values({
    documentId: created.id,
    version: nextVersion,
    objectKey: input.objectKey,
    fileName: input.fileName,
    mimeType: input.mimeType,
    sizeBytes: input.sizeBytes,
    contentHash: security?.contentHash ?? null,
    scanStatus: security?.scanStatus ?? 'clean',
    encryption: security?.encryption ?? 'none',
    uploadedById: actor.userId,
  })
  await recordDocumentAccess(
    {
      documentId: created.id,
      documentTitle: input.title,
      userId: actor.userId,
      action: 'version',
      detail: `v${nextVersion}`,
    },
    client,
  )
  return reload(created.id)
}

export async function archiveDocument(
  id: string,
  actor: ActorProfile,
): Promise<DocumentListItem> {
  const client = await db()
  if (!actor.isAdmin) throw smsForbidden()
  const [existing] = await client
    .select({ id: documents.id })
    .from(documents)
    .where(eq(documents.id, id))
    .limit(1)
  if (!existing) throw smsNotFound('Document not found.')
  await client
    .update(documents)
    .set({ status: 'archived', updatedAt: new Date().toISOString() })
    .where(eq(documents.id, id))
  await recordDocumentAccess(
    {
      documentId: id,
      userId: actor.userId,
      action: 'archive',
    },
    client,
  )
  return reload(id)
}

// ---------------------------------------------------------------------------
// Retention & legal hold (Phase 7)
// ---------------------------------------------------------------------------

/**
 * Updates the retention class, keep-until date and legal hold. A legal
 * hold requires a reason and always suspends secure purge. Changing the
 * class recomputes `retainUntil` from the upload date unless an explicit
 * date is supplied.
 */
export async function setDocumentRetention(
  id: string,
  input: DocumentRetentionUpdate,
  actor: ActorProfile,
): Promise<DocumentListItem> {
  const client = await db()
  if (!actor.isAdmin) throw smsForbidden()
  const [existing] = await client
    .select()
    .from(documents)
    .where(eq(documents.id, id))
    .limit(1)
  if (!existing) throw smsNotFound('Document not found.')

  const retentionClass =
    (input.retentionClass as DocumentRetentionClassValue | undefined) ??
    (existing.retentionClass as DocumentRetentionClassValue)
  const values: Record<string, unknown> = {
    retentionClass,
    updatedAt: new Date().toISOString(),
  }
  if (input.retentionClass !== undefined && input.retainUntil === undefined) {
    values.retainUntil = computeRetainUntil(retentionClass, existing.createdAt)
  }
  if (input.retainUntil !== undefined) values.retainUntil = input.retainUntil
  if (input.legalHold !== undefined) {
    values.legalHold = input.legalHold
    values.legalHoldReason = input.legalHold
      ? (input.legalHoldReason ?? null)
      : null
  } else if (input.legalHoldReason !== undefined) {
    values.legalHoldReason = input.legalHoldReason
  }

  await client.update(documents).set(values).where(eq(documents.id, id))
  await recordDocumentAccess(
    {
      documentId: id,
      documentTitle: existing.title,
      userId: actor.userId,
      action: 'retention',
      detail: `class=${retentionClass} hold=${String(values.legalHold ?? existing.legalHold)}`,
    },
    client,
  )
  return reload(id)
}

// ---------------------------------------------------------------------------
// Guardian consent (Phase 7)
// ---------------------------------------------------------------------------

export async function listDocumentConsents(
  documentId: string,
  actor: ActorProfile,
): Promise<DocumentConsent[]> {
  await getDocumentForActor(documentId, actor)
  const client = await db()
  const rows = await client
    .select()
    .from(documentConsents)
    .where(eq(documentConsents.documentId, documentId))
    .orderBy(desc(documentConsents.createdAt))
  return rows.map((row) => toJsonModel<DocumentConsent>(row))
}

/**
 * Grants or revokes guardian consent for a sensitive document. One row
 * per (document, guardian); a re-grant clears the revocation timestamp.
 */
export async function setDocumentConsent(
  documentId: string,
  input: DocumentConsentInput,
  actor: ActorProfile,
): Promise<DocumentConsent> {
  const client = await db()
  const [document] = await client
    .select()
    .from(documents)
    .where(eq(documents.id, documentId))
    .limit(1)
  if (!document) throw smsNotFound('Document not found.')

  const ownerId = input.ownerId ?? document.ownerId
  if (!ownerId) {
    throw smsConflict(
      'Consent requires a document owned by a student or guardian record.',
    )
  }
  const guardianUserId = input.guardianUserId ?? null
  const now = new Date().toISOString()
  const [existing] = await client
    .select()
    .from(documentConsents)
    .where(
      and(
        eq(documentConsents.documentId, documentId),
        guardianUserId
          ? eq(documentConsents.guardianUserId, guardianUserId)
          : isNull(documentConsents.guardianUserId),
      ),
    )
    .limit(1)

  let id: string
  if (existing) {
    id = existing.id
    await client
      .update(documentConsents)
      .set({
        status: input.status,
        grantedAt: input.status === 'granted' ? now : existing.grantedAt,
        revokedAt: input.status === 'revoked' ? now : null,
        expiresAt:
          input.expiresAt !== undefined ? input.expiresAt : existing.expiresAt,
        updatedAt: now,
      })
      .where(eq(documentConsents.id, id))
  } else {
    id = crypto.randomUUID()
    await client.insert(documentConsents).values({
      id,
      documentId,
      ownerType: document.ownerType,
      ownerId,
      guardianUserId,
      consentType: input.consentType ?? 'document_access',
      status: input.status,
      grantedAt: input.status === 'granted' ? now : null,
      revokedAt: input.status === 'revoked' ? now : null,
      expiresAt: input.expiresAt ?? null,
      createdById: actor.userId,
    })
  }

  await recordDocumentAccess(
    {
      documentId,
      documentTitle: document.title,
      userId: actor.userId,
      action: 'consent',
      detail: `${input.status}${input.consentType ? `:${input.consentType}` : ''}`,
    },
    client,
  )
  const [row] = await client
    .select()
    .from(documentConsents)
    .where(eq(documentConsents.id, id))
    .limit(1)
  return toJsonModel<DocumentConsent>(row!)
}

// ---------------------------------------------------------------------------
// Expiry processing (requirements §7)
// ---------------------------------------------------------------------------

const LIVE_STATUSES = ['draft', 'submitted', 'under_review', 'approved', 'published'] as const

/**
 * Documents whose expiry falls inside the warning window (or has already
 * passed) and are still live. Drives the renewal panel on the documents
 * page.
 */
export async function listExpiringDocuments(
  withinDays: number = DOCUMENT_EXPIRY_WARNING_DAYS,
  nowIso: string = new Date().toISOString(),
): Promise<DocumentListItem[]> {
  const client = await db()
  const cutoff = new Date(
    Date.parse(nowIso) + Math.max(0, withinDays) * 86_400_000,
  ).toISOString()
  const rows = await listSelect(client)
    .where(
      and(
        isNotNull(documents.expiresAt),
        lte(documents.expiresAt, cutoff),
        inArray(documents.status, [...LIVE_STATUSES]),
      ),
    )
    .orderBy(asc(documents.expiresAt))
  return rows.map((row) =>
    toJsonModel<DocumentListItem>({
      ...row.document,
      createdByName: row.createdByName,
    }),
  )
}

export interface DocumentExpiryOutcome {
  markedExpired: number
  remindersSent: number
}

/**
 * Scheduled expiry pass. Two independent steps:
 *   1. Flip live documents whose expiry has passed to `expired`.
 *   2. Send ONE in-app renewal reminder to the uploader for each live
 *      document entering the 30-day window (`expiry_notified_at` makes
 *      this idempotent across cron runs).
 */
export async function processDocumentExpiry(
  nowIso: string = new Date().toISOString(),
  clientOverride?: SmsDb,
): Promise<DocumentExpiryOutcome> {
  const client = clientOverride ?? (await db())

  const expiredRows = await client
    .update(documents)
    .set({ status: 'expired', updatedAt: nowIso })
    .where(
      and(
        isNotNull(documents.expiresAt),
        lt(documents.expiresAt, nowIso),
        inArray(documents.status, [...LIVE_STATUSES]),
      ),
    )
    .returning({ id: documents.id })

  const cutoff = new Date(
    Date.parse(nowIso) + DOCUMENT_EXPIRY_WARNING_DAYS * 86_400_000,
  ).toISOString()
  const due = await client
    .select({
      id: documents.id,
      title: documents.title,
      expiresAt: documents.expiresAt,
      createdById: documents.createdById,
    })
    .from(documents)
    .where(
      and(
        isNotNull(documents.expiresAt),
        gte(documents.expiresAt, nowIso),
        lte(documents.expiresAt, cutoff),
        inArray(documents.status, ['approved', 'published'] as const),
        isNull(documents.expiryNotifiedAt),
      ),
    )

  const pending = due.filter((row) => row.createdById)
  if (pending.length > 0) {
    await client.insert(notifications).values(
      pending.map((row) => ({
        userId: row.createdById!,
        type: 'document.expiry',
        title: 'Document nearing expiry',
        body: `"${row.title}" expires on ${row.expiresAt}. Upload a renewal to keep it valid.`,
        link: '/documents',
      })),
    )
    await client
      .update(documents)
      .set({ expiryNotifiedAt: nowIso })
      .where(
        inArray(
          documents.id,
          pending.map((row) => row.id),
        ),
      )
  }

  return {
    markedExpired: expiredRows.length,
    remindersSent: pending.length,
  }
}
