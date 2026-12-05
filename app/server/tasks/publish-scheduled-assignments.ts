/**
 * Scheduled Task: publish due assignments.
 *
 * Registered by its file-derived name and invoked by the same five-minute
 * Cloudflare Cron Trigger as announcement publishing. A scheduled
 * assignment becomes visible to eligible students only after this task
 * changes its status to published.
 */
import { publishDueAssignments } from '../services/assignments'
import { createWorkerD1Database, type D1Database } from '../utils/db'

interface TaskContext {
  cloudflare?: { env?: { DB?: D1Database } }
}

export default defineTask({
  meta: {
    name: 'publish-scheduled-assignments',
    description:
      'Publishes scheduled assignments whose published_at time is due.',
  },
  async run(payload: { context?: TaskContext }) {
    const env = payload.context?.cloudflare?.env
    if (import.meta.dev && !env) {
      return {
        result: 'skipped',
        reason: 'Nuxt dev has no Workers cron bindings; use wrangler dev --test-scheduled.',
      }
    }
    if (!env?.DB || typeof env.DB.prepare !== 'function') {
      throw new Error(
        'The DB (D1) binding is not available in the scheduled task.',
      )
    }
    const { db } = createWorkerD1Database(env.DB)
    const result = await publishDueAssignments(db)
    console.log(
      `[cron] publish-scheduled-assignments: ${result.published} published.`,
    )
    return { result: 'success', ...result }
  },
})
