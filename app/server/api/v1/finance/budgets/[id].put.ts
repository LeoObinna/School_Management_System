/** PUT /api/v1/finance/budgets/{id} — revise a draft/rejected budget. */
import { defineEventHandler, getRouterParam, readBody } from 'h3'
import { requirePermission } from '~/server/utils/auth/rbac'
import { parseBody, parseInput } from '~/server/utils/validation'
import { budgetUpdateSchema, idParamSchema } from '~/shared/schemas'
import { updateBudget } from '~/server/services/expenses'
import { writeAudit } from '~/server/utils/audit'

export default defineEventHandler(async (event) => {
  const auth = requirePermission(event, 'budgets.manage')
  const { id } = parseInput(idParamSchema, {
    id: getRouterParam(event, 'id'),
  })
  const data = parseBody(budgetUpdateSchema, await readBody(event))
  const budget = await updateBudget(id, data)
  await writeAudit(event, {
    userId: auth.user.id,
    action: 'budget.update',
    resource: 'budget',
    resourceId: id,
    description: `Revised budget ${budget.name}.`,
  })
  return budget
})
