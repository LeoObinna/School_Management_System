/**
 * GET /api/v1/finance/export/invoices
 *
 * Accounting hand-off export of invoices (billed, paid, balance) for
 * the current scope. `?format=csv` (default) or `xlsx`.
 * Requires `finance.export`.
 */
import { defineEventHandler, getQuery } from 'h3'
import { requirePermission } from '~/server/utils/auth/rbac'
import { parseQueryData } from '~/server/utils/validation'
import { invoiceListQuerySchema } from '~/shared/schemas'
import { getFinanceActor, listInvoices } from '~/server/services/finance'
import { koboToNaira } from '~/shared/utils/money'
import {
  parseFormat,
  sendCsv,
  sendWorkbook,
  type ExportRow,
} from '~/server/utils/exports'

const HEADERS = [
  'Invoice',
  'Student',
  'Admission no',
  'Class',
  'Session',
  'Term',
  'Status',
  'Issued',
  'Due',
  'Total (NGN)',
  'Paid (NGN)',
  'Balance (NGN)',
]

export default defineEventHandler(async (event) => {
  const auth = requirePermission(event, 'finance.export')
  const query = parseQueryData(invoiceListQuerySchema, getQuery(event))
  const format = parseFormat(event)
  const actor = await getFinanceActor(auth)
  const { data } = await listInvoices(query, actor)

  const rows: ExportRow[] = data.map((invoice) => [
    invoice.invoiceNumber,
    invoice.studentName,
    invoice.admissionNumber,
    invoice.className,
    invoice.sessionName,
    invoice.termName,
    invoice.status,
    invoice.issueDate,
    invoice.dueDate,
    koboToNaira(invoice.total),
    koboToNaira(invoice.amountPaid),
    koboToNaira(invoice.balance),
  ])

  if (format === 'xlsx') {
    return sendWorkbook(event, 'invoices.xlsx', HEADERS, rows)
  }
  return sendCsv(event, 'invoices.csv', HEADERS, rows)
})
