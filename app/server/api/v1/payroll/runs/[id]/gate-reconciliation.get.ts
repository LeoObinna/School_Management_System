/** GET /api/v1/payroll/runs/{id}/gate-reconciliation — pay vs gate attendance. */
import { defineEventHandler, getRouterParam } from 'h3'
import { requirePermission } from '~/server/utils/auth/rbac'
import { parseInput } from '~/server/utils/validation'
import { idParamSchema } from '~/shared/schemas'
import { payrollGateReconciliation } from '~/server/services/payroll'

export default defineEventHandler(async (event) => {
  requirePermission(event, 'payroll.view')
  const { id } = parseInput(idParamSchema, {
    id: getRouterParam(event, 'id'),
  })
  return payrollGateReconciliation(id)
})
