/**
 * Secure purge job (requirements §7, Phase 7).
 *
 * A document becomes eligible when its retention date has passed and no
 * legal hold is active. Purging destroys every R2 object (current +
 * every immutable version) and tombstones the metadata row
 * (`purged_at`), leaving the access/purge audit trail intact. Rows are
 * never hard-deleted, so history remains provable.
 *
 * The R2 delete is injected so the same routine runs from the manual
 * admin route and the cron task (which has a binding but no H3 event).
 */
import { and, asc, eq, isNotNull, isNull, lte, ne } from 'drizzle-orm'
import {
  documentPurges,
  documentVersions,
  documents,
} from '../../database/schema'
import type { DocumentPurgeOutcome } from '../../shared/types'
import { isPurgeEligible } from '../../shared/utils/document-security-policy'
import type { SmsDb } from '../utils/pagination'
import { recordDocumentAccess } from './documents'

async function db(): Promise<SmsDb> {
  return (await import('../utils/db')).db
}

export interface PurgeCandidate {
  id: string
  title: string
  objectKey: string
  retentionClass: string
  retainUntil: string | null
  legalHold: boolean
  purgedAt: string | null
}

export async function listPurgeCandidates(
  nowIso: string,
  limit = 100,
  clientOverride?: SmsDb,
): Promise<PurgeCandidate[]> {
  const client = clientOverride ?? (await db())
  const rows = await client
    .select({
      id: documents.id,
      title: documents.title,
      objectKey: documents.objectKey,
      retentionClass: documents.retentionClass,
      retainUntil: documents.retainUntil,
      legalHold: documents.legalHold,
      purgedAt: documents.purgedAt,
    })
    .from(documents)
    .where(
      and(
        isNull(documents.purgedAt),
        eq(documents.legalHold, false),
        isNotNull(documents.retainUntil),
        lte(documents.retainUntil, nowIso),
        ne(documents.retentionClass, 'permanent'),
      ),
    )
    .orderBy(asc(documents.retainUntil))
    .limit(Math.min(Math.max(limit, 1), 500))
  return rows.filter((row) =>
    isPurgeEligible(
      {
        retentionClass: row.retentionClass,
        retainUntil: row.retainUntil,
        legalHold: row.legalHold,
        purgedAt: row.purgedAt,
      },
      nowIso,
    ),
  )
}

export interface ProcessPurgeInput {
  nowIso: string
  /** Deletes one R2 object; throws when the delete failed. */
  deleteObject: (key: string) => Promise<void>
  purgedById: string | null
  /** Optional cap for one pass (defaults to 100). */
  limit?: number
  clientOverride?: SmsDb
}

/**
 * Destroys bytes for every eligible document and writes a purge log row.
 * If any object delete fails the document is skipped (left untouched) so
 * a later run can retry — we never tombstone bytes that may still exist.
 */
export async function processDocumentPurges(
  input: ProcessPurgeInput,
): Promise<DocumentPurgeOutcome> {
  const client = input.clientOverride ?? (await db())
  const candidates = await listPurgeCandidates(
    input.nowIso,
    input.limit ?? 100,
    client,
  )
  let purged = 0
  let skipped = 0
  let keysDeleted = 0

  for (const candidate of candidates) {
    const versions = await client
      .select({ objectKey: documentVersions.objectKey })
      .from(documentVersions)
      .where(eq(documentVersions.documentId, candidate.id))
    const keys = new Set<string>([
      candidate.objectKey,
      ...versions.map((row) => row.objectKey),
    ])

    try {
      for (const key of keys) {
        await input.deleteObject(key)
        keysDeleted += 1
      }
    } catch {
      skipped += 1
      continue
    }

    await client
      .update(documents)
      .set({ purgedAt: input.nowIso, updatedAt: input.nowIso })
      .where(eq(documents.id, candidate.id))
    await client.insert(documentPurges).values({
      documentId: candidate.id,
      documentTitle: candidate.title,
      objectKeys: JSON.stringify([...keys]),
      reason: `retention:${candidate.retentionClass}`,
      purgedById: input.purgedById,
      purgedAt: input.nowIso,
    })
    await recordDocumentAccess(
      {
        documentId: candidate.id,
        documentTitle: candidate.title,
        userId: input.purgedById,
        action: 'purge',
        detail: `retention=${candidate.retentionClass} keys=${keys.size}`,
      },
      client,
    )
    purged += 1
  }

  return { purged, skipped, keysDeleted }
}
