/** POST /api/v1/documents/:id/archive */
import { defineEventHandler, getRouterParam } from 'h3'
import { requirePermission } from '~/server/utils/auth/rbac'
import { resolveActorProfile } from '~/server/utils/auth/actor'
import { archiveDocument } from '~/server/services/documents'
import { writeAudit } from '~/server/utils/audit'

export default defineEventHandler(async (event) => {
  const auth = requirePermission(event, 'documents.manage')
  const id = getRouterParam(event, 'id')!
  const actor = await resolveActorProfile(event, 'documents.manage')
  const document = await archiveDocument(id, actor)
  await writeAudit(event, {
    userId: auth.user.id,
    action: 'document.archive',
    resource: 'document',
    resourceId: id,
    description: `Archived document "${document.title}".`,
  })
  return document
})
