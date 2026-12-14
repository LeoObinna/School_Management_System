/**
 * Scheduled Task: publish due CMS pages (Phase 8).
 *
 * Invoked by the Cloudflare Cron Trigger every 5 minutes
 * (`[triggers] crons` in wrangler.toml → nitro.scheduledTasks in
 * nuxt.config.ts). The registered name is the file-derived
 * "publish-scheduled-cms-pages".
 *
 * In local development the task is inert unless run with
 * `wrangler dev --test-scheduled` and a request to /__scheduled.
 */
import { publishDueCmsPages } from '../services/cms'
import {
  createWorkerD1Database,
  type AppDatabase,
  type D1Database,
} from '../utils/db'

interface TaskEnv {
  DB?: D1Database
}

interface TaskContext {
  cloudflare?: { env?: TaskEnv }
}

export default defineTask({
  meta: {
    name: 'publish-scheduled-cms-pages',
    description:
      'Publishes scheduled CMS pages whose scheduled_for time is due.',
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
      throw new Error(
        'The DB (D1) binding is not available in the scheduled task.',
      )
    }
    const { db } = createWorkerD1Database(env.DB)
    const result = await runPublish(db)
    console.log(
      `[cron] publish-scheduled-cms-pages: ${result.published} published.`,
    )
    return { result: 'success', ...result }
  },
})

async function runPublish(db: AppDatabase) {
  return publishDueCmsPages(db)
}
