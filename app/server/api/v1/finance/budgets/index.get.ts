/** GET /api/v1/finance/budgets */
import { defineEventHandler, getQuery } from 'h3'
import { requirePermission } from '~/server/utils/auth/rbac'
import { parseQueryData } from '~/server/utils/validation'
import { budgetListQuerySchema } from '~/shared/schemas'
import { listBudgets } from '~/server/services/expenses'

export default defineEventHandler(async (event) => {
  requirePermission(event, 'budgets.view')
  const query = parseQueryData(budgetListQuerySchema, getQuery(event))
  return listBudgets(query)
})
