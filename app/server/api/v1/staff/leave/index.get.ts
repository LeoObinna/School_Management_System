/** GET /api/v1/staff/leave */
import { defineEventHandler, getQuery } from 'h3'
import { requirePermission } from '~/server/utils/auth/rbac'
import { parseQueryData } from '~/server/utils/validation'
import { staffLeaveListQuerySchema } from '~/shared/schemas'
import { resolveActorProfile } from '~/server/utils/auth/actor'
import { listStaffLeave } from '~/server/services/staff-leave'

export default defineEventHandler(async (event) => {
  requirePermission(event, 'staff.leave.request')
  const actor = await resolveActorProfile(event, 'staff.leave.request')
  const query = parseQueryData(staffLeaveListQuerySchema, getQuery(event))
  return listStaffLeave(query, actor)
})
