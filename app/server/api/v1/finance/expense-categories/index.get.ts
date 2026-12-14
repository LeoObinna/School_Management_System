/** GET /api/v1/finance/expense-categories */
import { defineEventHandler } from 'h3'
import { requirePermission } from '~/server/utils/auth/rbac'
import { listExpenseCategories } from '~/server/services/expenses'

export default defineEventHandler(async (event) => {
  requirePermission(event, 'expenses.view')
  return listExpenseCategories()
})
