/** POST /api/v1/staff/leave */
import { defineEventHandler, readBody, setResponseStatus } from 'h3'
import { requirePermission } from '~/server/utils/auth/rbac'
import { parseBody } from '~/server/utils/validation'
import { staffLeaveCreateSchema } from '~/shared/schemas'
import { resolveActorProfile } from '~/server/utils/auth/actor'
import { createStaffLeave } from '~/server/services/staff-leave'
import { writeAudit } from '~/server/utils/audit'

export default defineEventHandler(async (event) => {
  const auth = requirePermission(event, 'staff.leave.request')
  const actor = await resolveActorProfile(event, 'staff.leave.request')
  const input = parseBody(staffLeaveCreateSchema, await readBody(event))
  const record = await createStaffLeave(input, actor)
  await writeAudit(event, {
    userId: auth.user.id,
    action: 'staff.leave.request',
    resource: 'staff_leave_request',
    resourceId: record.id,
    description: `Leave requested ${record.startDate} → ${record.endDate}.`,
  })
  setResponseStatus(event, 201)
  return record
})
