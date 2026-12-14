/** POST /api/v1/finance/budgets/{id}/submit — send for owner approval. */
import { defineEventHandler, getRouterParam, setResponseStatus } from 'h3'
import { requirePermission } from '~/server/utils/auth/rbac'
import { parseInput } from '~/server/utils/validation'
import { idParamSchema } from '~/shared/schemas'
import { submitBudget } from '~/server/services/expenses'
import { writeAudit } from '~/server/utils/audit'

export default defineEventHandler(async (event) => {
  const auth = requirePermission(event, 'budgets.manage')
  const { id } = parseInput(idParamSchema, {
    id: getRouterParam(event, 'id'),
  })
  const budget = await submitBudget(id, auth.user.id)
  await writeAudit(event, {
    userId: auth.user.id,
    action: 'budget.submit',
    resource: 'budget',
    resourceId: id,
    description: `Submitted budget ${budget.name} for approval.`,
  })
  setResponseStatus(event, 202)
  return budget
})
