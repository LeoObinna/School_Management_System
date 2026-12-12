/** POST /api/v1/documents/:id/reject — return to uploader with reason. */
import { defineEventHandler, getRouterParam, readBody } from 'h3'
import { requirePermission } from '~/server/utils/auth/rbac'
import { parseBody } from '~/server/utils/validation'
import { documentRejectSchema } from '~/shared/schemas'
import { resolveActorProfile } from '~/server/utils/auth/actor'
import { rejectDocument } from '~/server/services/documents'
import { writeAudit } from '~/server/utils/audit'

export default defineEventHandler(async (event) => {
  const auth = requirePermission(event, 'documents.approve')
  const id = getRouterParam(event, 'id')!
  const actor = await resolveActorProfile(event, 'documents.approve')
  const input = parseBody(documentRejectSchema, await readBody(event))
  const document = await rejectDocument(id, input, actor)
  await writeAudit(event, {
    userId: auth.user.id,
    action: 'document.reject',
    resource: 'document',
    resourceId: id,
    description: `Rejected document "${document.title}": ${input.reason}`,
  })
  return document
})
