/** POST /api/v1/finance/bank-lines/{id}/match */
import { defineEventHandler, getRouterParam, readBody } from 'h3'
import { requirePermission } from '~/server/utils/auth/rbac'
import { parseBody, parseInput } from '~/server/utils/validation'
import { bankMatchSchema, idParamSchema } from '~/shared/schemas'
import { matchStatementLine } from '~/server/services/reconciliation'
import { writeAudit } from '~/server/utils/audit'

export default defineEventHandler(async (event) => {
  const auth = requirePermission(event, 'reconciliation.manage')
  const { id } = parseInput(idParamSchema, {
    id: getRouterParam(event, 'id'),
  })
  const data = parseBody(bankMatchSchema, await readBody(event))
  const summary = await matchStatementLine(id, data, auth.user.id)
  await writeAudit(event, {
    userId: auth.user.id,
    action: 'bank_line.match',
    resource: 'bank_statement_line',
    resourceId: id,
    description: data.paymentId
      ? `Matched line to payment ${data.paymentId}.`
      : `Matched line to expense ${data.expenseId}.`,
  })
  return summary
})
