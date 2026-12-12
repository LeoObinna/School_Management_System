/** POST /api/v1/security/pickup-authorizations */
import { defineEventHandler, readBody, setResponseStatus } from 'h3'
import { requireAnyPermission } from '~/server/utils/auth/rbac'
import { parseBody } from '~/server/utils/validation'
import { pickupAuthorizationCreateSchema } from '~/shared/schemas'
import { resolveActorProfile } from '~/server/utils/auth/actor'
import { createPickupAuthorization } from '~/server/services/security'
import { writeAudit } from '~/server/utils/audit'

export default defineEventHandler(async (event) => {
  const auth = requireAnyPermission(event, [
    'security.pickup.manage',
    'security.pickup.request',
  ])
  const actor = await resolveActorProfile(event, 'security.pickup.manage')
  const input = parseBody(
    pickupAuthorizationCreateSchema,
    await readBody(event),
  )
  const created = await createPickupAuthorization(input, actor)
  await writeAudit(event, {
    userId: auth.user.id,
    action: 'security.pickup.create',
    resource: 'pickup_authorization',
    resourceId: created.id,
    description: `Added pick-up person ${created.name} for ${created.studentName}.`,
  })
  setResponseStatus(event, 201)
  return created
})
