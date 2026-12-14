/** POST /api/v1/finance/expenses/{id}/pay — pay an approved expense. */
import { defineEventHandler, getRouterParam, readBody } from 'h3'
import { requirePermission } from '~/server/utils/auth/rbac'
import { parseBody, parseInput } from '~/server/utils/validation'
import { expensePaySchema, idParamSchema } from '~/shared/schemas'
import { payExpense } from '~/server/services/expenses'
import { writeAudit } from '~/server/utils/audit'

export default defineEventHandler(async (event) => {
  const auth = requirePermission(event, 'expenses.manage')
  const { id } = parseInput(idParamSchema, {
    id: getRouterParam(event, 'id'),
  })
  const data = parseBody(expensePaySchema, await readBody(event))
  const expense = await payExpense(id, data, auth.user.id)
  await writeAudit(event, {
    userId: auth.user.id,
    action: 'expense.pay',
    resource: 'expense',
    resourceId: id,
    description: `Paid expense ${expense.expenseNumber} by ${expense.paymentMethod}.`,
  })
  return expense
})
