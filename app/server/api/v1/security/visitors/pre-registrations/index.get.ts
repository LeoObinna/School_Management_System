/** GET /api/v1/security/visitors/pre-registrations */
import { defineEventHandler, getQuery } from 'h3'
import { requirePermission } from '~/server/utils/auth/rbac'
import { parseQueryData } from '~/server/utils/validation'
import { visitorPreRegistrationListQuerySchema } from '~/shared/schemas'
import { listVisitorPreRegistrations } from '~/server/services/security'

export default defineEventHandler(async (event) => {
  requirePermission(event, 'security.visitors.manage')
  const query = parseQueryData(
    visitorPreRegistrationListQuerySchema,
    getQuery(event),
  )
  return listVisitorPreRegistrations(query)
})
