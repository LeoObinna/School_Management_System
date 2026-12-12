/** GET /api/v1/security/pickup-authorizations/:id/photo */
import { defineEventHandler, getRouterParam } from 'h3'
import { requireAnyPermission } from '~/server/utils/auth/rbac'
import { resolveActorProfile } from '~/server/utils/auth/actor'
import { streamObject } from '~/server/utils/storage'
import { getPickupPhotoKey } from '~/server/services/security'

export default defineEventHandler(async (event) => {
  requireAnyPermission(event, [
    'security.pickup.manage',
    'security.pickup.request',
  ])
  const id = getRouterParam(event, 'id')!
  const actor = await resolveActorProfile(event, 'security.pickup.manage')
  const key = await getPickupPhotoKey(id, actor)
  return streamObject(event, key, 'pickup-photo')
})
