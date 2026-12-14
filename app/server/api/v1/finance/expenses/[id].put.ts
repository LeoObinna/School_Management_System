/** PUT /api/v1/finance/expenses/{id} — edit a draft/rejected expense. */
import { defineEventHandler, getRouterParam, readBody } from 'h3'
import { requirePermission } from '~/server/utils/auth/rbac'
import { parseBody, parseInput } from '~/server/utils/validation'
import { expenseUpdateSchema, idParamSchema } from '~/shared/schemas'
import { updateExpense } from '~/server/services/expenses'
import { writeAudit } from '~/server/utils/audit'

export default defineEventHandler(async (event) => {
  const auth = requirePermission(event, 'expenses.manage')
  const { id } = parseInput(idParamSchema, {
    id: getRouterParam(event, 'id'),
  })
  const data = parseBody(expenseUpdateSchema, await readBody(event))
  const expense = await updateExpense(id, data)
  await writeAudit(event, {
    userId: auth.user.id,
    action: 'expense.update',
    resource: 'expense',
    resourceId: id,
    description: `Updated expense ${expense.expenseNumber}.`,
  })
  return expense
})
