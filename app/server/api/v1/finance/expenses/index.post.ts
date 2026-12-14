/** POST /api/v1/finance/expenses — record a draft expense. */
import { defineEventHandler, readBody, setResponseStatus } from 'h3'
import { requirePermission } from '~/server/utils/auth/rbac'
import { parseBody } from '~/server/utils/validation'
import { expenseCreateSchema } from '~/shared/schemas'
import { createExpense } from '~/server/services/expenses'
import { writeAudit } from '~/server/utils/audit'

export default defineEventHandler(async (event) => {
  const auth = requirePermission(event, 'expenses.manage')
  const data = parseBody(expenseCreateSchema, await readBody(event))
  const expense = await createExpense(data, auth.user.id)
  await writeAudit(event, {
    userId: auth.user.id,
    action: 'expense.create',
    resource: 'expense',
    resourceId: expense.id,
    description: `Recorded expense ${expense.expenseNumber} for ${expense.amountKobo} kobo.`,
  })
  setResponseStatus(event, 201)
  return expense
})
