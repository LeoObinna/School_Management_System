/** GET /api/v1/documents/:id/consent — guardian consent records. */
import { defineEventHandler, getRouterParam } from 'h3'
import { requirePermission } from '~/server/utils/auth/rbac'
import { resolveActorProfile } from '~/server/utils/auth/actor'
import { listDocumentConsents } from '~/server/services/documents'

export default defineEventHandler(async (event) => {
  requirePermission(event, 'consent.view')
  const id = getRouterParam(event, 'id')!
  const actor = await resolveActorProfile(event, 'documents.manage')
  return { data: await listDocumentConsents(id, actor) }
})
