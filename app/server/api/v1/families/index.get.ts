/** GET /api/v1/families */
import { defineEventHandler, getQuery } from 'h3'
import { requirePermission } from '~/server/utils/auth/rbac'
import { parseInput } from '~/server/utils/validation'
import { familyListQuerySchema } from '~/shared/schemas'
import { listFamilies } from '~/server/services/families'

export default defineEventHandler(async (event) => {
  requirePermission(event, 'families.view')
  const query = parseInput(familyListQuerySchema, getQuery(event))
  return listFamilies(query)
})
