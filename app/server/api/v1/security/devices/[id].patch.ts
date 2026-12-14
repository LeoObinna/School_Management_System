/** PATCH /api/v1/security/devices/:id — rename, move or revoke a device. */
import { defineEventHandler, getRouterParam, readBody } from 'h3'
import { requirePermission } from '~/server/utils/auth/rbac'
import { parseBody } from '~/server/utils/validation'
import { gateDeviceUpdateSchema } from '~/shared/schemas'
import { updateGateDevice } from '~/server/services/gate-devices'
import { writeAudit } from '~/server/utils/audit'

export default defineEventHandler(async (event) => {
  const auth = requirePermission(event, 'gate.devices.manage')
  const id = getRouterParam(event, 'id')!
  const input = parseBody(gateDeviceUpdateSchema, await readBody(event))
  const device = await updateGateDevice(id, input)
  await writeAudit(event, {
    userId: auth.user.id,
    action: 'security.device.update',
    resource: 'gate_device',
    resourceId: device.id,
    description: `Gate device updated: ${device.name} (${device.status}).`,
  })
  return device
})
