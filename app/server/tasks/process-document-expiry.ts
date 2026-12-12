/**
 * Scheduled Task: document expiry + renewal reminders (Phase 26).
 *
 * Runs on the shared every-5-minute Cron Trigger and self-gates to once
 * per UTC day via an EDGE_KV marker. The service pass is idempotent on
 * its own (`expiry_notified_at`), so a crash mid-run is safe to retry.
 */
import { processDocumentExpiry } from '../services/documents'
import { createWorkerD1Database, type D1Database } from '../utils/db'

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
}

interface TaskContext {
  cloudflare?: { env?: TaskEnv }
}

export default defineTask({
  meta: {
    name: 'process-document-expiry',
    description:
      'Marks expired documents and sends one renewal reminder per document.',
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

    const today = new Date().toISOString().slice(0, 10)
    const markerKey = `cron:document-expiry:${today}`
    if (await env.EDGE_KV.get(markerKey)) {
      return { result: 'skipped', date: today }
    }

    const { db } = createWorkerD1Database(env.DB)
    const outcome = await processDocumentExpiry(new Date().toISOString(), db)
    await env.EDGE_KV.put(markerKey, new Date().toISOString(), {
      expirationTtl: 60 * 60 * 48,
    })
    console.log(
      `[cron] process-document-expiry: ${outcome.markedExpired} expired, ${outcome.remindersSent} reminders.`,
    )
    return { result: 'success', date: today, ...outcome }
  },
})
