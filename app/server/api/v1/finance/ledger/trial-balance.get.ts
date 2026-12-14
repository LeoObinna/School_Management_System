/** GET /api/v1/finance/ledger/trial-balance */
import { defineEventHandler } from 'h3'
import { requirePermission } from '~/server/utils/auth/rbac'
import { trialBalance } from '~/server/services/ledger'

export default defineEventHandler(async (event) => {
  requirePermission(event, 'reports.view')
  return trialBalance()
})
