/** POST /api/v1/staff/leave/:id/decision */
import { defineEventHandler, getRouterParam, readBody } from 'h3'
import { requirePermission } from '~/server/utils/auth/rbac'
import { parseBody, parseInput } from '~/server/utils/validation'
import { idParamSchema, staffLeaveDecisionSchema } from '~/shared/schemas'
import { resolveActorProfile } from '~/server/utils/auth/actor'
import { decideStaffLeave } from '~/server/services/staff-leave'
import { writeAudit } from '~/server/utils/audit'

export default defineEventHandler(async (event) => {
  const auth = requirePermission(event, 'staff.leave.manage')
  const actor = await resolveActorProfile(event, 'staff.leave.manage')
  const { id } = parseInput(idParamSchema, { id: getRouterParam(event, 'id') })
  const input = parseBody(staffLeaveDecisionSchema, await readBody(event))
  const record = await decideStaffLeave(id, input, actor)
  await writeAudit(event, {
    userId: auth.user.id,
    action: `staff.leave.${input.status}`,
    resource: 'staff_leave_request',
    resourceId: id,
    description: `Leave ${input.status} for ${record.personName}.`,
  })
  return record
})
