/** PUT /api/v1/documents/:id/retention — class, keep-until and legal hold. */
import { defineEventHandler, getRouterParam, readBody } from 'h3'
import { requirePermission } from '~/server/utils/auth/rbac'
import { parseBody } from '~/server/utils/validation'
import { documentRetentionUpdateSchema } from '~/shared/schemas'
import { setDocumentRetention } from '~/server/services/documents'
import { resolveActorProfile } from '~/server/utils/auth/actor'
import { writeAudit } from '~/server/utils/audit'

export default defineEventHandler(async (event) => {
  const auth = requirePermission(event, 'documents.retention.manage')
  const id = getRouterParam(event, 'id')!
  const actor = await resolveActorProfile(event, 'documents.retention.manage')
  const input = parseBody(
    documentRetentionUpdateSchema,
    (await readBody(event)) ?? {},
  )
  const document = await setDocumentRetention(id, input, actor)
  await writeAudit(event, {
    userId: auth.user.id,
    action: 'document.retention',
    resource: 'document',
    resourceId: id,
    description: `Retention set to ${document.retentionClass}; legal hold ${document.legalHold ? 'on' : 'off'}.`,
  })
  return document
})
