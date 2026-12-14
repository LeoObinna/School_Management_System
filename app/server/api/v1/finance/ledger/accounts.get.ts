/** GET /api/v1/finance/ledger/accounts — chart of accounts. */
import { defineEventHandler } from 'h3'
import { requirePermission } from '~/server/utils/auth/rbac'
import { listLedgerAccounts } from '~/server/services/ledger'

export default defineEventHandler(async (event) => {
  requirePermission(event, 'reports.view')
  return listLedgerAccounts()
})
