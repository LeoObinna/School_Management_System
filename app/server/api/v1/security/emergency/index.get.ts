/** GET /api/v1/security/emergency */
import { defineEventHandler, getQuery } from 'h3'
import { requireAnyPermission } from '~/server/utils/auth/rbac'
import { parseQueryData } from '~/server/utils/validation'
import { emergencyListQuerySchema } from '~/shared/schemas'
import { listEmergencyAlerts } from '~/server/services/security'

export default defineEventHandler(async (event) => {
  requireAnyPermission(event, [
    'security.view',
    'security.emergency.respond',
    'security.emergency.manage',
  ])
  const query = parseQueryData(emergencyListQuerySchema, getQuery(event))
  return listEmergencyAlerts(query)
})
