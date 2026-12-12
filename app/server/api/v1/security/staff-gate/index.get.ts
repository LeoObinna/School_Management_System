/** GET /api/v1/security/staff-gate — staff gate attendance log. */
import { defineEventHandler, getQuery } from 'h3'
import { requirePermission } from '~/server/utils/auth/rbac'
import { parseQueryData } from '~/server/utils/validation'
import { staffGateLogListQuerySchema } from '~/shared/schemas'
import { listStaffGateLogs } from '~/server/services/security'

export default defineEventHandler(async (event) => {
  requirePermission(event, 'security.view')
  const query = parseQueryData(staffGateLogListQuerySchema, getQuery(event))
  return listStaffGateLogs(query)
})
