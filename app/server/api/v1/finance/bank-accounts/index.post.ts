/** POST /api/v1/finance/bank-accounts */
import { defineEventHandler, readBody, setResponseStatus } from 'h3'
import { requirePermission } from '~/server/utils/auth/rbac'
import { parseBody } from '~/server/utils/validation'
import { bankAccountCreateSchema } from '~/shared/schemas'
import { createBankAccount } from '~/server/services/reconciliation'
import { writeAudit } from '~/server/utils/audit'

export default defineEventHandler(async (event) => {
  const auth = requirePermission(event, 'reconciliation.manage')
  const data = parseBody(bankAccountCreateSchema, await readBody(event))
  const account = await createBankAccount(data)
  await writeAudit(event, {
    userId: auth.user.id,
    action: 'bank_account.create',
    resource: 'bank_account',
    resourceId: account.id,
    description: `Added bank account ${account.name} (${account.bankName}).`,
  })
  setResponseStatus(event, 201)
  return account
})
