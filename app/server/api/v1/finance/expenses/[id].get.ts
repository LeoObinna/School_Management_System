/** GET /api/v1/finance/expenses/{id} */
import { defineEventHandler, getRouterParam } from 'h3'
import { requirePermission } from '~/server/utils/auth/rbac'
import { parseInput } from '~/server/utils/validation'
import { idParamSchema } from '~/shared/schemas'
import { getExpense } from '~/server/services/expenses'

export default defineEventHandler(async (event) => {
  requirePermission(event, 'expenses.view')
  const { id } = parseInput(idParamSchema, {
    id: getRouterParam(event, 'id'),
  })
  return getExpense(id)
})
