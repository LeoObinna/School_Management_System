/**
 * GET /api/v1/security/student-gate — drop-off/pick-up log.
 * Parents holding `security.pickup.request` see only their own children;
 * staff with `security.view` see everything (service enforces the scope).
 */
import { defineEventHandler, getQuery } from 'h3'
import { requireAnyPermission } from '~/server/utils/auth/rbac'
import { parseQueryData } from '~/server/utils/validation'
import { studentGateLogListQuerySchema } from '~/shared/schemas'
import { resolveActorProfile } from '~/server/utils/auth/actor'
import { listStudentGateLogs } from '~/server/services/security'

export default defineEventHandler(async (event) => {
  requireAnyPermission(event, ['security.view', 'security.pickup.request'])
  const query = parseQueryData(studentGateLogListQuerySchema, getQuery(event))
  const actor = await resolveActorProfile(event, 'security.view')
  return listStudentGateLogs(query, actor)
})
