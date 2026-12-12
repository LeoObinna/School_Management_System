/** GET /api/v1/security/pickup-authorizations */
import { defineEventHandler, getQuery } from 'h3'
import { requireAnyPermission } from '~/server/utils/auth/rbac'
import { parseQueryData } from '~/server/utils/validation'
import { pickupAuthorizationListQuerySchema } from '~/shared/schemas'
import { resolveActorProfile } from '~/server/utils/auth/actor'
import { listPickupAuthorizations } from '~/server/services/security'

export default defineEventHandler(async (event) => {
  requireAnyPermission(event, [
    'security.pickup.manage',
    'security.pickup.request',
  ])
  const query = parseQueryData(
    pickupAuthorizationListQuerySchema,
    getQuery(event),
  )
  const actor = await resolveActorProfile(event, 'security.pickup.manage')
  return listPickupAuthorizations(query, actor)
})
