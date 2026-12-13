/**
 * GET /api/v1/school-calendar
 * School days and closures for a date range (calendar.view).
 */
import { defineEventHandler, getQuery } from 'h3'
import { requirePermission } from '~/server/utils/auth/rbac'
import { parseQueryData } from '~/server/utils/validation'
import { calendarDayListQuerySchema } from '~/shared/schemas'
import { listCalendarDays } from '~/server/services/school-setup'

export default defineEventHandler(async (event) => {
  requirePermission(event, 'calendar.view')
  const query = parseQueryData(calendarDayListQuerySchema, getQuery(event))
  return listCalendarDays(query)
})
