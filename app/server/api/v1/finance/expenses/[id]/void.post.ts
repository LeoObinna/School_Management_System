/** POST /api/v1/finance/expenses/{id}/void */
import { defineEventHandler, getRouterParam } from 'h3'
import { requirePermission } from '~/server/utils/auth/rbac'
import { parseInput } from '~/server/utils/validation'
import { idParamSchema } from '~/shared/schemas'
import { voidExpense } from '~/server/services/expenses'
import { writeAudit } from '~/server/utils/audit'

export default defineEventHandler(async (event) => {
  const auth = requirePermission(event, 'expenses.manage')
  const { id } = parseInput(idParamSchema, {
    id: getRouterParam(event, 'id'),
  })
  const expense = await voidExpense(id, auth.user.id)
  await writeAudit(event, {
    userId: auth.user.id,
    action: 'expense.void',
    resource: 'expense',
    resourceId: id,
    description: `Voided expense ${expense.expenseNumber}.`,
  })
  return expense
})
