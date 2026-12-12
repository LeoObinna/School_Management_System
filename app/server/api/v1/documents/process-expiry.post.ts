/** POST /api/v1/documents/process-expiry — manual expiry pass (admin). */
import { defineEventHandler } from 'h3'
import { requirePermission } from '~/server/utils/auth/rbac'
import { processDocumentExpiry } from '~/server/services/documents'
import { writeAudit } from '~/server/utils/audit'

export default defineEventHandler(async (event) => {
  const auth = requirePermission(event, 'documents.manage')
  const outcome = await processDocumentExpiry(new Date().toISOString())
  await writeAudit(event, {
    userId: auth.user.id,
    action: 'document.expiry.process',
    resource: 'document',
    description: `Expiry pass: ${outcome.markedExpired} expired, ${outcome.remindersSent} reminders.`,
  })
  return outcome
})
