/** GET /api/v1/staff/substitutions — list cover arrangements. */
import { defineEventHandler, getQuery } from 'h3'
import { requirePermission } from '~/server/utils/auth/rbac'
import { parseQueryData } from '~/server/utils/validation'
import { substitutionListQuerySchema } from '~/shared/schemas'
import { listSubstitutions } from '~/server/services/staff-substitutions'

export default defineEventHandler(async (event) => {
  requirePermission(event, 'staff.substitutes.manage')
  const query = parseQueryData(substitutionListQuerySchema, getQuery(event))
  return listSubstitutions(query)
})
