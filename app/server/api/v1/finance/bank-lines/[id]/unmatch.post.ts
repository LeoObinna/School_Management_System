/** POST /api/v1/finance/bank-lines/{id}/unmatch */
import { defineEventHandler, getRouterParam } from 'h3'
import { requirePermission } from '~/server/utils/auth/rbac'
import { parseInput } from '~/server/utils/validation'
import { idParamSchema } from '~/shared/schemas'
import { unmatchStatementLine } from '~/server/services/reconciliation'
import { writeAudit } from '~/server/utils/audit'

export default defineEventHandler(async (event) => {
  const auth = requirePermission(event, 'reconciliation.manage')
  const { id } = parseInput(idParamSchema, {
    id: getRouterParam(event, 'id'),
  })
  const summary = await unmatchStatementLine(id, auth.user.id)
  await writeAudit(event, {
    userId: auth.user.id,
    action: 'bank_line.unmatch',
    resource: 'bank_statement_line',
    resourceId: id,
    description: 'Removed a statement line match.',
  })
  return summary
})
