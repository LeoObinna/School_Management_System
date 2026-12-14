/** POST /api/v1/documents/purge — secure purge of retention-due bytes. */
import { defineEventHandler } from 'h3'
import { requirePermission } from '~/server/utils/auth/rbac'
import { processDocumentPurges } from '~/server/services/document-retention'
import { deleteObject } from '~/server/utils/storage'
import { writeAudit } from '~/server/utils/audit'

export default defineEventHandler(async (event) => {
  const auth = requirePermission(event, 'documents.retention.manage')
  const outcome = await processDocumentPurges({
    nowIso: new Date().toISOString(),
    deleteObject: (key) => deleteObject(event, key),
    purgedById: auth.user.id,
  })
  await writeAudit(event, {
    userId: auth.user.id,
    action: 'document.purge',
    resource: 'document',
    description: `Secure purge: ${outcome.purged} purged, ${outcome.skipped} skipped, ${outcome.keysDeleted} objects deleted.`,
  })
  return outcome
})
