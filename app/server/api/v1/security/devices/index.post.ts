/** POST /api/v1/security/devices — register a gate device. */
import { defineEventHandler, readBody, setResponseStatus } from 'h3'
import { requirePermission } from '~/server/utils/auth/rbac'
import { parseBody } from '~/server/utils/validation'
import { gateDeviceCreateSchema } from '~/shared/schemas'
import { resolveActorProfile } from '~/server/utils/auth/actor'
import { registerGateDevice } from '~/server/services/gate-devices'
import { writeAudit } from '~/server/utils/audit'

export default defineEventHandler(async (event) => {
  const auth = requirePermission(event, 'gate.devices.manage')
  const actor = await resolveActorProfile(event, 'gate.devices.manage')
  const input = parseBody(gateDeviceCreateSchema, await readBody(event))
  const registration = await registerGateDevice(input, actor)
  await writeAudit(event, {
    userId: auth.user.id,
    action: 'security.device.register',
    resource: 'gate_device',
    resourceId: registration.device.id,
    description: `Gate device registered: ${registration.device.name}.`,
  })
  setResponseStatus(event, 201)
  return registration
})
