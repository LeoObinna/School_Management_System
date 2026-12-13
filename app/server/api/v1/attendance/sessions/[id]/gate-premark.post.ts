/** POST /api/v1/attendance/sessions/:id/gate-premark */
import { defineEventHandler, getRouterParam } from 'h3'
import { requirePermission } from '~/server/utils/auth/rbac'
import { parseInput } from '~/server/utils/validation'
import { idParamSchema } from '~/shared/schemas'
import { premarkAttendanceFromGate } from '~/server/services/schedule'
import { writeAudit } from '~/server/utils/audit'

export default defineEventHandler(async (event) => {
  const auth = requirePermission(event, 'attendance.mark')
  const { id } = parseInput(idParamSchema, {
    id: getRouterParam(event, 'id'),
  })
  const session = await premarkAttendanceFromGate(id, auth.user.id)
  await writeAudit(event, {
    userId: auth.user.id,
    action: 'attendance.gate_premark',
    resource: 'attendance_session',
    resourceId: id,
    description: `Applied gate pre-marks to the register for ${session.className} on ${session.date}.`,
  })
  return session
})
