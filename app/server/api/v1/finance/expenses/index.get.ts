/** GET /api/v1/finance/expenses */
import { defineEventHandler, getQuery } from 'h3'
import { requirePermission } from '~/server/utils/auth/rbac'
import { parseQueryData } from '~/server/utils/validation'
import { expenseListQuerySchema } from '~/shared/schemas'
import { listExpenses } from '~/server/services/expenses'

export default defineEventHandler(async (event) => {
  requirePermission(event, 'expenses.view')
  const query = parseQueryData(expenseListQuerySchema, getQuery(event))
  return listExpenses(query)
})
