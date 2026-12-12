/** POST /api/v1/documents/:id/submit — send a draft for review. */
import { defineEventHandler, getRouterParam } from 'h3'
import { requirePermission } from '~/server/utils/auth/rbac'
import { resolveActorProfile } from '~/server/utils/auth/actor'
import { submitDocument } from '~/server/services/documents'
import { writeAudit } from '~/server/utils/audit'

export default defineEventHandler(async (event) => {
  const auth = requirePermission(event, 'documents.manage')
  const id = getRouterParam(event, 'id')!
  const actor = await resolveActorProfile(event, 'documents.manage')
  const document = await submitDocument(id, actor)
  await writeAudit(event, {
    userId: auth.user.id,
    action: 'document.submit',
    resource: 'document',
    resourceId: id,
    description: `Submitted document "${document.title}" for review.`,
  })
  return document
})
