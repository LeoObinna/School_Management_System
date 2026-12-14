/** POST /api/v1/finance/budgets */
import { defineEventHandler, readBody, setResponseStatus } from 'h3'
import { requirePermission } from '~/server/utils/auth/rbac'
import { parseBody } from '~/server/utils/validation'
import { budgetCreateSchema } from '~/shared/schemas'
import { createBudget } from '~/server/services/expenses'
import { writeAudit } from '~/server/utils/audit'

export default defineEventHandler(async (event) => {
  const auth = requirePermission(event, 'budgets.manage')
  const data = parseBody(budgetCreateSchema, await readBody(event))
  const budget = await createBudget(data, auth.user.id)
  await writeAudit(event, {
    userId: auth.user.id,
    action: 'budget.create',
    resource: 'budget',
    resourceId: budget.id,
    description: `Created budget ${budget.name} (${budget.totalKobo} kobo).`,
  })
  setResponseStatus(event, 201)
  return budget
})
