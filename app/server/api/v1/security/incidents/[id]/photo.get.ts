/** GET /api/v1/security/incidents/:id/photo */
import { defineEventHandler, getRouterParam } from 'h3'
import { requireAnyPermission } from '~/server/utils/auth/rbac'
import { resolveActorProfile } from '~/server/utils/auth/actor'
import { streamObject } from '~/server/utils/storage'
import { getIncidentPhotoKey } from '~/server/services/security'

export default defineEventHandler(async (event) => {
  requireAnyPermission(event, [
    'security.incidents.report',
    'security.incidents.manage',
  ])
  const id = getRouterParam(event, 'id')!
  const actor = await resolveActorProfile(event, 'security.incidents.manage')
  const key = await getIncidentPhotoKey(id, actor)
  return streamObject(event, key, 'incident-photo')
})
