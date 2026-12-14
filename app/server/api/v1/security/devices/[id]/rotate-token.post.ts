/** POST /api/v1/security/devices/:id/rotate-token — issue a new token. */
import { defineEventHandler, getRouterParam } from 'h3'
import { requirePermission } from '~/server/utils/auth/rbac'
import { rotateGateDeviceToken } from '~/server/services/gate-devices'
import { writeAudit } from '~/server/utils/audit'

export default defineEventHandler(async (event) => {
  const auth = requirePermission(event, 'gate.devices.manage')
  const id = getRouterParam(event, 'id')!
  const registration = await rotateGateDeviceToken(id)
  await writeAudit(event, {
    userId: auth.user.id,
    action: 'security.device.rotate_token',
    resource: 'gate_device',
    resourceId: registration.device.id,
    description: `Gate device token rotated: ${registration.device.name}.`,
  })
  return registration
})
