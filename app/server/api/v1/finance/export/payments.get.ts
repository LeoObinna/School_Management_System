/**
 * GET /api/v1/finance/export/payments
 *
 * Accounting hand-off export of fee payments (verified and pending)
 * with receipt numbers, paging through the capped list endpoint.
 * `?format=csv` (default) or `xlsx`. Requires `finance.export`.
 */
import { defineEventHandler, getQuery } from 'h3'
import { requirePermission } from '~/server/utils/auth/rbac'
import { parseQueryData } from '~/server/utils/validation'
import { paymentListQuerySchema } from '~/shared/schemas'
import { getFinanceActor, listPayments } from '~/server/services/finance'
import { koboToNaira } from '~/shared/utils/money'
import {
  parseFormat,
  sendCsv,
  sendWorkbook,
  type ExportRow,
} from '~/server/utils/exports'

const HEADERS = [
  'Payment',
  'Receipt',
  'Invoice',
  'Student',
  'Admission no',
  'Method',
  'Status',
  'Amount (NGN)',
  'Paid at',
  'Verified at',
  'Provider reference',
  'Created at',
]

export default defineEventHandler(async (event) => {
  const auth = requirePermission(event, 'finance.export')
  const query = parseQueryData(paymentListQuerySchema, getQuery(event))
  const format = parseFormat(event)
  const actor = await getFinanceActor(auth)

  const rows: ExportRow[] = []
  for (let page = 1; page <= 50; page += 1) {
    const result = await listPayments({ ...query, page, perPage: 100 }, actor)
    for (const payment of result.data) {
      rows.push([
        payment.paymentReference,
        payment.receiptNumber,
        payment.invoiceNumber,
        payment.studentName,
        payment.admissionNumber,
        payment.method,
        payment.status,
        koboToNaira(payment.amount),
        payment.paidAt,
        payment.verifiedAt,
        payment.providerReference,
        payment.createdAt,
      ])
    }
    if (result.data.length < 100) break
  }

  if (format === 'xlsx') {
    return sendWorkbook(event, 'payments.xlsx', HEADERS, rows)
  }
  return sendCsv(event, 'payments.csv', HEADERS, rows)
})
