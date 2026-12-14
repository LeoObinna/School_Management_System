/**
 * Scheduled Task: document retention secure purge (Phase 7).
 *
 * Runs on the shared every-5-minute Cron Trigger and self-gates to once
 * per UTC day via an EDGE_KV marker. A document is purged only when its
 * keep-until date has passed and no legal hold is active; bytes are
 * deleted from R2 and the metadata row is tombstoned with `purged_at`.
 */
import { processDocumentPurges } from '../services/document-retention'
import { createWorkerD1Database, type D1Database } from '../utils/db'

interface R2BucketLike {
  delete(key: string): Promise<void>
}

interface KvLike {
  get(key: string): Promise<string | null>
  put(
    key: string,
    value: string,
    opts?: { expirationTtl?: number },
  ): Promise<void>
}

interface TaskEnv {
  DB?: D1Database
  EDGE_KV?: KvLike
  R2_BUCKET?: R2BucketLike
}

interface TaskContext {
  cloudflare?: { env?: TaskEnv }
}

export default defineTask({
  meta: {
    name: 'process-document-retention',
    description:
      'Destroys retention-due document bytes and tombstones their metadata.',
  },
  async run(payload: { context?: TaskContext }) {
    const env = payload.context?.cloudflare?.env
    if (import.meta.dev && !env) {
      return {
        result: 'skipped',
        reason:
          'Nuxt dev has no Workers cron bindings; use wrangler dev --test-scheduled.',
      }
    }
    if (!env) {
      throw new Error('Cloudflare env is unavailable in the scheduled task.')
    }
    if (!env.DB || typeof env.DB.prepare !== 'function') {
      throw new Error('The DB (D1) binding is not available in the scheduled task.')
    }
    if (!env.EDGE_KV || typeof env.EDGE_KV.get !== 'function') {
      throw new Error('The EDGE_KV binding is not available in the scheduled task.')
    }
    if (!env.R2_BUCKET || typeof env.R2_BUCKET.delete !== 'function') {
      throw new Error('The R2_BUCKET binding is not available in the scheduled task.')
    }

    const today = new Date().toISOString().slice(0, 10)
    const markerKey = `cron:document-retention:${today}`
    if (await env.EDGE_KV.get(markerKey)) {
      return { result: 'skipped', date: today }
    }

    const { db } = createWorkerD1Database(env.DB)
    const bucket = env.R2_BUCKET
    const outcome = await processDocumentPurges({
      nowIso: new Date().toISOString(),
      deleteObject: (key) => bucket.delete(key),
      purgedById: null,
      clientOverride: db,
    })
    await env.EDGE_KV.put(markerKey, new Date().toISOString(), {
      expirationTtl: 60 * 60 * 48,
    })
    console.log(
      `[cron] process-document-retention: ${outcome.purged} purged, ${outcome.skipped} skipped, ${outcome.keysDeleted} objects deleted.`,
    )
    return { result: 'success', date: today, ...outcome }
  },
})
