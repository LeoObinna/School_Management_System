/** PATCH /api/v1/security/pickup-authorizations/:id */
import { defineEventHandler, getRouterParam, readBody } from 'h3'
import { requireAnyPermission } from '~/server/utils/auth/rbac'
import { parseBody } from '~/server/utils/validation'
import { pickupAuthorizationUpdateSchema } from '~/shared/schemas'
import { resolveActorProfile } from '~/server/utils/auth/actor'
import { updatePickupAuthorization } from '~/server/services/security'

export default defineEventHandler(async (event) => {
  requireAnyPermission(event, [
    'security.pickup.manage',
    'security.pickup.request',
  ])
  const id = getRouterParam(event, 'id')!
  const actor = await resolveActorProfile(event, 'security.pickup.manage')
  const input = parseBody(
    pickupAuthorizationUpdateSchema,
    await readBody(event),
  )
  return updatePickupAuthorization(id, input, actor)
})
