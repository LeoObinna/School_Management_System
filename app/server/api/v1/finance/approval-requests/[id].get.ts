/** GET /api/v1/finance/approval-requests/{id} */
import { defineEventHandler, getRouterParam } from 'h3'
import { requireAnyPermission } from '~/server/utils/auth/rbac'
import { parseInput } from '~/server/utils/validation'
import { idParamSchema } from '~/shared/schemas'
import {
  getFinanceActor,
  getFinanceApprovalRequest,
} from '~/server/services/finance'

export default defineEventHandler(async (event) => {
  const auth = requireAnyPermission(event, [
    'payments.approve',
    'payments.refund',
  ])
  const { id } = parseInput(idParamSchema, {
    id: getRouterParam(event, 'id'),
  })
  const actor = await getFinanceActor(auth)
  return getFinanceApprovalRequest(id, actor)
})
