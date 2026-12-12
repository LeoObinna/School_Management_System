/** POST /api/v1/documents/:id/approve — approve or publish (§7.2). */
import { defineEventHandler, getRouterParam, readBody } from 'h3'
import { requirePermission } from '~/server/utils/auth/rbac'
import { parseBody } from '~/server/utils/validation'
import { documentApproveSchema } from '~/shared/schemas'
import { resolveActorProfile } from '~/server/utils/auth/actor'
import { approveDocument } from '~/server/services/documents'
import { writeAudit } from '~/server/utils/audit'

export default defineEventHandler(async (event) => {
  const auth = requirePermission(event, 'documents.approve')
  const id = getRouterParam(event, 'id')!
  const actor = await resolveActorProfile(event, 'documents.approve')
  const input = parseBody(documentApproveSchema, await readBody(event) ?? {})
  const document = await approveDocument(id, input, actor)
  await writeAudit(event, {
    userId: auth.user.id,
    action: input.publish ? 'document.publish' : 'document.approve',
    resource: 'document',
    resourceId: id,
    description: `${input.publish ? 'Published' : 'Approved'} document "${document.title}".`,
  })
  return document
})
