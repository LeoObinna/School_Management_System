/** POST /api/v1/finance/expense-categories */
import { defineEventHandler, readBody, setResponseStatus } from 'h3'
import { requirePermission } from '~/server/utils/auth/rbac'
import { parseBody } from '~/server/utils/validation'
import { expenseCategoryCreateSchema } from '~/shared/schemas'
import { createExpenseCategory } from '~/server/services/expenses'
import { writeAudit } from '~/server/utils/audit'

export default defineEventHandler(async (event) => {
  const auth = requirePermission(event, 'expenses.manage')
  const data = parseBody(expenseCategoryCreateSchema, await readBody(event))
  const category = await createExpenseCategory(data)
  await writeAudit(event, {
    userId: auth.user.id,
    action: 'expense_category.create',
    resource: 'expense_category',
    resourceId: category.id,
    description: `Created expense category ${category.name}.`,
  })
  setResponseStatus(event, 201)
  return category
})
