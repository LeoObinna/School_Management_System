/** POST /api/v1/security/staff-gate — record a staff in/out scan. */
import { defineEventHandler, readBody, setResponseStatus } from 'h3'
import { requirePermission } from '~/server/utils/auth/rbac'
import { parseBody } from '~/server/utils/validation'
import { staffGateLogCreateSchema } from '~/shared/schemas'
import { resolveActorProfile } from '~/server/utils/auth/actor'
import { recordStaffGateLog } from '~/server/services/security'
import { writeAudit } from '~/server/utils/audit'

export default defineEventHandler(async (event) => {
  const auth = requirePermission(event, 'security.gate.manage')
  const actor = await resolveActorProfile(event, 'security.gate.manage')
  const input = parseBody(staffGateLogCreateSchema, await readBody(event))
  const log = await recordStaffGateLog(input, actor)
  await writeAudit(event, {
    userId: auth.user.id,
    action: 'security.staff_gate',
    resource: 'staff_gate_log',
    resourceId: log.id,
    description: `Staff ${input.direction === 'in' ? 'check-in' : 'check-out'}: ${log.personName}.`,
  })
  setResponseStatus(event, 201)
  return log
})
