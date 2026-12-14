/** GET /api/v1/finance/budgets/{id}/variance — planned vs paid spend. */
import { defineEventHandler, getRouterParam } from 'h3'
import { requirePermission } from '~/server/utils/auth/rbac'
import { parseInput } from '~/server/utils/validation'
import { idParamSchema } from '~/shared/schemas'
import { budgetVariance } from '~/server/services/expenses'

export default defineEventHandler(async (event) => {
  requirePermission(event, 'budgets.view')
  const { id } = parseInput(idParamSchema, {
    id: getRouterParam(event, 'id'),
  })
  return budgetVariance(id)
})
