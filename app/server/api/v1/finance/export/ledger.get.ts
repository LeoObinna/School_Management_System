/**
 * GET /api/v1/finance/export/ledger
 *
 * Accounting hand-off export of journal lines, optionally filtered by
 * date range and account. `?format=csv` (default) or `xlsx`.
 * Requires `finance.export`.
 */
import { defineEventHandler, getQuery } from 'h3'
import { z } from 'zod'
import { requirePermission } from '~/server/utils/auth/rbac'
import { parseQueryData } from '~/server/utils/validation'
import { dateStringSchema } from '~/shared/schemas'
import { listLedgerEntries } from '~/server/services/ledger'
import { koboToNaira } from '~/shared/utils/money'
import {
  parseFormat,
  sendCsv,
  sendWorkbook,
  type ExportRow,
} from '~/server/utils/exports'

const querySchema = z.object({
  from: dateStringSchema.optional(),
  to: dateStringSchema.optional(),
  accountId: z.string().min(1).optional(),
})

const HEADERS = [
  'Posted at',
  'Transaction',
  'Source',
  'Memo',
  'Account code',
  'Account name',
  'Debit (NGN)',
  'Credit (NGN)',
]

export default defineEventHandler(async (event) => {
  requirePermission(event, 'finance.export')
  const query = parseQueryData(querySchema, getQuery(event))
  const format = parseFormat(event)
  const { data } = await listLedgerEntries(query)

  const rows: ExportRow[] = data.map((entry) => [
    entry.postedAt,
    entry.transactionId,
    entry.sourceType,
    entry.memo,
    entry.accountCode,
    entry.accountName,
    koboToNaira(entry.debitKobo),
    koboToNaira(entry.creditKobo),
  ])

  if (format === 'xlsx') {
    return sendWorkbook(event, 'ledger-entries.xlsx', HEADERS, rows)
  }
  return sendCsv(event, 'ledger-entries.csv', HEADERS, rows)
})
