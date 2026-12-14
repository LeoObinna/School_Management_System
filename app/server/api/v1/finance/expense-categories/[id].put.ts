/** PUT /api/v1/finance/expense-categories/{id} */
import { defineEventHandler, getRouterParam, readBody } from 'h3'
import { requirePermission } from '~/server/utils/auth/rbac'
import { parseBody, parseInput } from '~/server/utils/validation'
import { expenseCategoryUpdateSchema, idParamSchema } from '~/shared/schemas'
import { updateExpenseCategory } from '~/server/services/expenses'
import { writeAudit } from '~/server/utils/audit'

export default defineEventHandler(async (event) => {
  const auth = requirePermission(event, 'expenses.manage')
  const { id } = parseInput(idParamSchema, {
    id: getRouterParam(event, 'id'),
  })
  const data = parseBody(expenseCategoryUpdateSchema, await readBody(event))
  const category = await updateExpenseCategory(id, data)
  await writeAudit(event, {
    userId: auth.user.id,
    action: 'expense_category.update',
    resource: 'expense_category',
    resourceId: id,
    description: `Updated expense category ${category.name}.`,
  })
  return category
})
