/** GET /api/v1/payroll/runs/{id} */
import { defineEventHandler, getRouterParam } from 'h3'
import { requirePermission } from '~/server/utils/auth/rbac'
import { parseInput } from '~/server/utils/validation'
import { idParamSchema } from '~/shared/schemas'
import { getPayrollRun } from '~/server/services/payroll'

export default defineEventHandler(async (event) => {
  requirePermission(event, 'payroll.view')
  const { id } = parseInput(idParamSchema, {
    id: getRouterParam(event, 'id'),
  })
  return getPayrollRun(id)
})
