/** GET /api/v1/finance/ageing — debtors ageing buckets. */
import { defineEventHandler, getQuery } from 'h3'
import { requireAnyPermission } from '~/server/utils/auth/rbac'
import { parseQueryData } from '~/server/utils/validation'
import { ageingQuerySchema } from '~/shared/schemas'
import { debtorsAgeing } from '~/server/services/ageing'

export default defineEventHandler(async (event) => {
  // Staff reporting surface: parents can view an invoice but never the
  // whole debtors book.
  requireAnyPermission(event, ['finance.export', 'reports.export'])
  const query = parseQueryData(ageingQuerySchema, getQuery(event))
  return debtorsAgeing(query)
})
