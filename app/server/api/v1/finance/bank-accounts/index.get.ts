/** GET /api/v1/finance/bank-accounts */
import { defineEventHandler } from 'h3'
import { requirePermission } from '~/server/utils/auth/rbac'
import { listBankAccounts } from '~/server/services/reconciliation'

export default defineEventHandler(async (event) => {
  requirePermission(event, 'reconciliation.view')
  return listBankAccounts()
})
