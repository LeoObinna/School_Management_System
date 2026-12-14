/** POST /api/v1/finance/expenses/{id}/submit — send for owner approval. */
import { defineEventHandler, getRouterParam, setResponseStatus } from 'h3'
import { requirePermission } from '~/server/utils/auth/rbac'
import { parseInput } from '~/server/utils/validation'
import { idParamSchema } from '~/shared/schemas'
import { submitExpense } from '~/server/services/expenses'
import { writeAudit } from '~/server/utils/audit'

export default defineEventHandler(async (event) => {
  const auth = requirePermission(event, 'expenses.manage')
  const { id } = parseInput(idParamSchema, {
    id: getRouterParam(event, 'id'),
  })
  const expense = await submitExpense(id, auth.user.id)
  await writeAudit(event, {
    userId: auth.user.id,
    action: 'expense.submit',
    resource: 'expense',
    resourceId: id,
    description: `Submitted expense ${expense.expenseNumber} for approval.`,
  })
  setResponseStatus(event, 202)
  return expense
})
