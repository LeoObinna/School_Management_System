/** GET /api/v1/finance/vendors */
import { defineEventHandler, getQuery } from 'h3'
import { requirePermission } from '~/server/utils/auth/rbac'
import { parseQueryData } from '~/server/utils/validation'
import { vendorListQuerySchema } from '~/shared/schemas'
import { listVendors } from '~/server/services/expenses'

export default defineEventHandler(async (event) => {
  requirePermission(event, 'expenses.view')
  const query = parseQueryData(vendorListQuerySchema, getQuery(event))
  return listVendors(query)
})
