/** GET /api/v1/security/visitors */
import { defineEventHandler, getQuery } from 'h3'
import { requirePermission } from '~/server/utils/auth/rbac'
import { parseQueryData } from '~/server/utils/validation'
import { visitorListQuerySchema } from '~/shared/schemas'
import { listVisitors } from '~/server/services/security'

export default defineEventHandler(async (event) => {
  requirePermission(event, 'security.visitors.manage')
  const query = parseQueryData(visitorListQuerySchema, getQuery(event))
  return listVisitors(query)
})
