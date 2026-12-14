/** GET /api/v1/finance/ledger/entries — recent journal lines. */
import { defineEventHandler, getQuery } from 'h3'
import { requirePermission } from '~/server/utils/auth/rbac'
import { parseQueryData } from '~/server/utils/validation'
import { ledgerEntryQuerySchema } from '~/shared/schemas'
import { listLedgerEntries } from '~/server/services/ledger'

export default defineEventHandler(async (event) => {
  requirePermission(event, 'reports.view')
  const query = parseQueryData(ledgerEntryQuerySchema, getQuery(event))
  return listLedgerEntries(query)
})
