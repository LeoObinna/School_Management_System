/** GET /api/v1/students/:id/health */
import { defineEventHandler, getRouterParam } from 'h3'
import { requirePermission } from '~/server/utils/auth/rbac'
import { parseInput } from '~/server/utils/validation'
import { idParamSchema } from '~/shared/schemas'
import { getStudentHealth } from '~/server/services/people-records'

export default defineEventHandler(async (event) => {
  requirePermission(event, 'students.health.view')
  const { id } = parseInput(idParamSchema, { id: getRouterParam(event, 'id') })
  return getStudentHealth(id)
})
