/** GET /api/v1/staff/contracts/:id */
import { defineEventHandler, getRouterParam } from 'h3'
import { requirePermission } from '~/server/utils/auth/rbac'
import { getContract } from '~/server/services/hr-contracts'

export default defineEventHandler(async (event) => {
  requirePermission(event, 'staff.contracts.view')
  return getContract(getRouterParam(event, 'id')!)
})
