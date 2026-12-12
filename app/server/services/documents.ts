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
import { documents, notifications, users } from '../../database/schema'
import { DOCUMENT_EXPIRY_WARNING_DAYS } from '../../shared/utils/document-categories'
import type {
  DocumentApprove,
  DocumentCreate,
  DocumentListQuery,
  DocumentReject,
  DocumentUpdate,
} from '../../shared/schemas'
import type { DocumentAccess, DocumentListItem } from '../../shared/types'
import { smsForbidden, smsNotFound } from '../utils/http-errors'
import type { ActorProfile } from '../utils/auth/actor'
import type { SmsDb } from '../utils/pagination'
import { toJsonModel } from '../utils/serialize'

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

export async function createDocument(
  input: DocumentCreate,
  actor: ActorProfile,
): Promise<DocumentListItem> {
  const client = await db()
  if (!actor.isAdmin) {
    throw smsForbidden()
  }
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
      createdById: actor.userId,
    })
    .returning({ id: documents.id })
  if (!created) {
    throw smsNotFound('Document could not be saved.')
  }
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

/** Deletes metadata; caller purges the returned R2 object key. */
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
    .where(eq(documents.id, id))
    .returning({ objectKey: documents.objectKey })
  if (!row) {
    throw smsNotFound('Document not found.')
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
  await client
    .update(documents)
    .set({
      status: 'submitted',
      submittedAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    })
    .where(eq(documents.id, id))
  return reload(id)
}

/**
 * Approver publishes or approves a document. Two-person rule: a
 * restricted/confidential document cannot be approved by its uploader.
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
  if (needsSecondPerson && existing.createdById === actor.userId) {
    throw smsForbidden(
      'Restricted and confidential documents must be approved by a second person.',
    )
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
    .select({ id: documents.id })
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
  return reload(id)
}

/**
 * Creates the next version of an existing document as a new row. The
 * previous row is retained (never overwritten), satisfying §7.1 rule 4.
 */
export async function createDocumentVersion(
  sourceId: string,
  input: DocumentCreate,
  actor: ActorProfile,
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
      version: source.version + 1,
      replacesDocumentId: source.id,
      expiresAt: input.expiresAt ?? source.expiresAt,
      ownerType: source.ownerType,
      ownerId: source.ownerId,
      objectKey: input.objectKey,
      fileName: input.fileName,
      mimeType: input.mimeType,
      sizeBytes: input.sizeBytes,
      createdById: actor.userId,
    })
    .returning({ id: documents.id })
  if (!created) throw smsNotFound('Document version could not be saved.')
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
  return reload(id)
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
