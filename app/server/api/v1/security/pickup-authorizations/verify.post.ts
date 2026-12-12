/** POST /api/v1/security/pickup-authorizations/verify — guard checks a PIN. */
import { defineEventHandler, readBody } from 'h3'
import { requirePermission } from '~/server/utils/auth/rbac'
import { parseBody } from '~/server/utils/validation'
import { pickupCodeVerifySchema } from '~/shared/schemas'
import { verifyPickupCode } from '~/server/services/security'
import { writeAudit } from '~/server/utils/audit'

export default defineEventHandler(async (event) => {
  const auth = requirePermission(event, 'security.pickup.manage')
  const input = parseBody(pickupCodeVerifySchema, await readBody(event))
  const authorization = await verifyPickupCode(input.code)
  await writeAudit(event, {
    userId: auth.user.id,
    action: 'security.pickup.verify',
    resource: 'pickup_authorization',
    resourceId: authorization.id,
    description: `Pick-up code verified for ${authorization.name} / ${authorization.studentName}.`,
  })
  return authorization
})
