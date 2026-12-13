/**
 * DELETE /api/v1/school-calendar/:id
 */
import { defineEventHandler, getRouterParam } from 'h3'
import { requirePermission } from '~/server/utils/auth/rbac'
import { parseInput } from '~/server/utils/validation'
import { idParamSchema } from '~/shared/schemas'
import { deleteCalendarDay } from '~/server/services/school-setup'
import { writeAudit } from '~/server/utils/audit'

export default defineEventHandler(async (event) => {
  const auth = requirePermission(event, 'calendar.manage')
  const { id } = parseInput(idParamSchema, { id: getRouterParam(event, 'id') })
  await deleteCalendarDay(id)
  await writeAudit(event, {
    userId: auth.user.id,
    action: 'calendar.delete',
    resource: 'school_calendar_day',
    resourceId: id,
    description: 'Removed a calendar day.',
  })
  return { ok: true }
})
