/** GET /api/v1/finance/bank-statements/{id} — statement + reconciliation. */
import { defineEventHandler, getRouterParam } from 'h3'
import { requirePermission } from '~/server/utils/auth/rbac'
import { parseInput } from '~/server/utils/validation'
import { idParamSchema } from '~/shared/schemas'
import { getReconciliationSummary } from '~/server/services/reconciliation'

export default defineEventHandler(async (event) => {
  requirePermission(event, 'reconciliation.view')
  const { id } = parseInput(idParamSchema, {
    id: getRouterParam(event, 'id'),
  })
  return getReconciliationSummary(id)
})
