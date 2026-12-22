/** GET /api/v1/families/:id */
import { defineEventHandler, getRouterParam } from 'h3'
import { requirePermission } from '~/server/utils/auth/rbac'
import { parseInput } from '~/server/utils/validation'
import { idParamSchema } from '~/shared/schemas'
import { getFamilyDetail } from '~/server/services/families'

export default defineEventHandler(async (event) => {
  requirePermission(event, 'families.view')
  const { id } = parseInput(idParamSchema, { id: getRouterParam(event, 'id') })
  return getFamilyDetail(id)
})
