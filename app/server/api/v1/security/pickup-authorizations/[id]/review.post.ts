/** POST /api/v1/security/pickup-authorizations/:id/review */
import { defineEventHandler, getRouterParam, readBody } from 'h3'
import { requirePermission } from '~/server/utils/auth/rbac'
import { parseBody } from '~/server/utils/validation'
import { pickupAuthorizationReviewSchema } from '~/shared/schemas'
import { resolveActorProfile } from '~/server/utils/auth/actor'
import { reviewPickupAuthorization } from '~/server/services/security'
import { writeAudit } from '~/server/utils/audit'

export default defineEventHandler(async (event) => {
  const auth = requirePermission(event, 'security.pickup.manage')
  const id = getRouterParam(event, 'id')!
  const actor = await resolveActorProfile(event, 'security.pickup.manage')
  const input = parseBody(
    pickupAuthorizationReviewSchema,
    await readBody(event),
  )
  const updated = await reviewPickupAuthorization(id, input, actor)
  await writeAudit(event, {
    userId: auth.user.id,
    action: `security.pickup.${input.status}`,
    resource: 'pickup_authorization',
    resourceId: id,
    description: `Pick-up person ${updated.name} marked ${input.status}.`,
  })
  return updated
})
