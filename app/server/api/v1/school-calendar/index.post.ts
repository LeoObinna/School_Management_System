/**
 * POST /api/v1/school-calendar
 * Upserts one campus date (calendar.manage). Reposting a date corrects it.
 */
import { defineEventHandler, readBody, setResponseStatus } from 'h3'
import { requirePermission } from '~/server/utils/auth/rbac'
import { parseBody } from '~/server/utils/validation'
import { calendarDayUpsertSchema } from '~/shared/schemas'
import { upsertCalendarDay } from '~/server/services/school-setup'
import { writeAudit } from '~/server/utils/audit'

export default defineEventHandler(async (event) => {
  const auth = requirePermission(event, 'calendar.manage')
  const data = parseBody(calendarDayUpsertSchema, await readBody(event))
  const day = await upsertCalendarDay(data, auth.user.id)
  await writeAudit(event, {
    userId: auth.user.id,
    action: 'calendar.upsert',
    resource: 'school_calendar_day',
    resourceId: day.id,
    description: `Set ${day.date} as ${day.kind}.`,
  })
  setResponseStatus(event, 201)
  return day
})
