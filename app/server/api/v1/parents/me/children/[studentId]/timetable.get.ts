/** GET /api/v1/parents/me/children/:studentId/timetable */
import { defineEventHandler, getQuery, getRouterParam } from 'h3'
import { requirePermission } from '~/server/utils/auth/rbac'
import { resolveActorProfile } from '~/server/utils/auth/actor'
import { parseInput, parseQueryData } from '~/server/utils/validation'
import { idParamSchema, timetableListQuerySchema } from '~/shared/schemas'
import { getChildTimetable } from '~/server/services/parents-self'

export default defineEventHandler(async (event) => {
  requirePermission(event, 'timetable.view')
  const { id: studentId } = parseInput(idParamSchema, {
    id: getRouterParam(event, 'studentId'),
  })
  const query = parseQueryData(timetableListQuerySchema, getQuery(event))
  const actor = await resolveActorProfile(event, 'timetable.view')
  return getChildTimetable(studentId, query, actor)
})
