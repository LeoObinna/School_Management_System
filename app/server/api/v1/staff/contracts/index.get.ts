/** GET /api/v1/staff/contracts — list employment contracts. */
import { defineEventHandler, getQuery } from 'h3'
import { requirePermission } from '~/server/utils/auth/rbac'
import { parseQueryData } from '~/server/utils/validation'
import { staffContractListQuerySchema } from '~/shared/schemas'
import { listContracts } from '~/server/services/hr-contracts'

export default defineEventHandler(async (event) => {
  requirePermission(event, 'staff.contracts.view')
  const query = parseQueryData(staffContractListQuerySchema, getQuery(event))
  return listContracts(query)
})
