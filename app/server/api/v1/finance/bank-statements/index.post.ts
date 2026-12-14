/** POST /api/v1/finance/bank-statements */
import { defineEventHandler, readBody, setResponseStatus } from 'h3'
import { requirePermission } from '~/server/utils/auth/rbac'
import { parseBody } from '~/server/utils/validation'
import { bankStatementCreateSchema } from '~/shared/schemas'
import { createBankStatement } from '~/server/services/reconciliation'
import { writeAudit } from '~/server/utils/audit'

export default defineEventHandler(async (event) => {
  const auth = requirePermission(event, 'reconciliation.manage')
  const data = parseBody(bankStatementCreateSchema, await readBody(event))
  const statement = await createBankStatement(data, auth.user.id)
  await writeAudit(event, {
    userId: auth.user.id,
    action: 'bank_statement.create',
    resource: 'bank_statement',
    resourceId: statement.id,
    description: `Recorded statement ${statement.periodStart}–${statement.periodEnd} for ${statement.bankAccountName}.`,
  })
  setResponseStatus(event, 201)
  return statement
})
