/** GET /api/v1/finance/refunds — refund requests and their state. */
import { defineEventHandler, getQuery } from 'h3'
import { requirePermission } from '~/server/utils/auth/rbac'
import { parseQueryData } from '~/server/utils/validation'
import { refundListQuerySchema } from '~/shared/schemas'
import { listRefunds } from '~/server/services/refunds'

export default defineEventHandler(async (event) => {
  requirePermission(event, 'payments.view')
  const query = parseQueryData(refundListQuerySchema, getQuery(event))
  return listRefunds(query)
})
