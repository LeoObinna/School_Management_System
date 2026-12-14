/**
 * Scheduled Task: daily encrypted backup (Phase 9).
 *
 * Registered in nuxt.config.ts's 5-minute cron list and self-gates to
 * one run per UTC day through an EDGE_KV marker (same pattern as
 * send-fee-reminders). The restore drill is deliberately not scheduled:
 * it is an operator action with recorded evidence.
 *
 * Inert under plain `nuxt dev` (no Worker env); use
 * `wrangler dev --test-scheduled` to exercise it locally.
 */
import { createBackup } from '../services/backup'
import { deriveBackupKeyMaterial } from '../utils/backups/crypto'
import { getEdgeKvFromEnv } from '../utils/auth/edge-kv'
import {
  createWorkerD1Database,
  type D1Database,
} from '../utils/db'
import type { R2BucketLike } from '../utils/storage'

interface TaskEnv {
  DB?: D1Database
  R2_BUCKET?: R2BucketLike
  EDGE_KV?: unknown
  SESSION_SECRET?: string
}

interface TaskContext {
  cloudflare?: { env?: TaskEnv }
}

const RUN_MARKER = 'backup:daily'

export default defineTask({
  meta: {
    name: 'run-daily-backup',
    description:
      'Creates one encrypted logical backup per UTC day and stores it in R2.',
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
      throw new Error('The DB (D1) binding is not available in the backup task.')
    }
    if (!env.R2_BUCKET) {
      throw new Error(
        'The R2_BUCKET binding is not available; backups cannot be stored.',
      )
    }

    const today = new Date().toISOString().slice(0, 10)
    const kv = getEdgeKvFromEnv(env)
    if (kv) {
      const last = await kv.get(RUN_MARKER)
      if (last === today) {
        return { result: 'skipped', reason: 'A backup already ran today.' }
      }
    }

    const keyMaterial = deriveBackupKeyMaterial(env.SESSION_SECRET ?? '')
    const { db } = createWorkerD1Database(env.DB)
    const run = await createBackup(
      { db, bucket: env.R2_BUCKET, keyMaterial },
      { trigger: 'scheduled', note: 'Daily scheduled backup.' },
    )

    if (kv) await kv.put(RUN_MARKER, today)
    console.log(
      `[cron] run-daily-backup: ${run.objectKey} (${run.sizeBytes} bytes).`,
    )
    return {
      result: 'success',
      runId: run.id,
      objectKey: run.objectKey,
      sizeBytes: run.sizeBytes,
    }
  },
})
