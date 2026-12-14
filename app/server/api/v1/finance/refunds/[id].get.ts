/** GET /api/v1/finance/refunds/{id} */
import { defineEventHandler, getRouterParam } from 'h3'
import { requirePermission } from '~/server/utils/auth/rbac'
import { parseInput } from '~/server/utils/validation'
import { idParamSchema } from '~/shared/schemas'
import { getRefund } from '~/server/services/refunds'

export default defineEventHandler(async (event) => {
  requirePermission(event, 'payments.view')
  const { id } = parseInput(idParamSchema, {
    id: getRouterParam(event, 'id'),
  })
  return getRefund(id)
})
