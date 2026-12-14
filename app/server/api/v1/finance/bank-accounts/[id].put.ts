/** PUT /api/v1/finance/bank-accounts/{id} */
import { defineEventHandler, getRouterParam, readBody } from 'h3'
import { requirePermission } from '~/server/utils/auth/rbac'
import { parseBody, parseInput } from '~/server/utils/validation'
import { bankAccountUpdateSchema, idParamSchema } from '~/shared/schemas'
import { updateBankAccount } from '~/server/services/reconciliation'
import { writeAudit } from '~/server/utils/audit'

export default defineEventHandler(async (event) => {
  const auth = requirePermission(event, 'reconciliation.manage')
  const { id } = parseInput(idParamSchema, {
    id: getRouterParam(event, 'id'),
  })
  const data = parseBody(bankAccountUpdateSchema, await readBody(event))
  const account = await updateBankAccount(id, data)
  await writeAudit(event, {
    userId: auth.user.id,
    action: 'bank_account.update',
    resource: 'bank_account',
    resourceId: id,
    description: `Updated bank account ${account.name}.`,
  })
  return account
})
