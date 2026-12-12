/** GET /api/v1/parents/me/children/:studentId/assignments */
import { defineEventHandler, getQuery, getRouterParam } from 'h3'
import { requirePermission } from '~/server/utils/auth/rbac'
import { resolveActorProfile } from '~/server/utils/auth/actor'
import { parseInput, parseQueryData } from '~/server/utils/validation'
import { assignmentListQuerySchema, idParamSchema } from '~/shared/schemas'
import { getChildAssignments } from '~/server/services/parents-self'

export default defineEventHandler(async (event) => {
  requirePermission(event, 'assignments.view')
  const { id: studentId } = parseInput(idParamSchema, {
    id: getRouterParam(event, 'studentId'),
  })
  const query = parseQueryData(assignmentListQuerySchema, getQuery(event))
  const actor = await resolveActorProfile(event, 'assignments.view')
  return getChildAssignments(studentId, query, actor)
})
