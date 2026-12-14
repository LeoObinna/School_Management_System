/** POST /api/v1/finance/bank-statements/{id}/close — lock the period. */
import { defineEventHandler, getRouterParam } from 'h3'
import { requirePermission } from '~/server/utils/auth/rbac'
import { parseInput } from '~/server/utils/validation'
import { idParamSchema } from '~/shared/schemas'
import { closeBankStatement } from '~/server/services/reconciliation'
import { writeAudit } from '~/server/utils/audit'

export default defineEventHandler(async (event) => {
  const auth = requirePermission(event, 'reconciliation.manage')
  const { id } = parseInput(idParamSchema, {
    id: getRouterParam(event, 'id'),
  })
  const summary = await closeBankStatement(id, auth.user.id)
  await writeAudit(event, {
    userId: auth.user.id,
    action: 'bank_statement.close',
    resource: 'bank_statement',
    resourceId: id,
    description: 'Closed and locked the reconciliation period.',
  })
  return summary
})
