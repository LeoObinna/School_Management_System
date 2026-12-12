/** GET /api/v1/finance/approval-requests */
import { defineEventHandler, getQuery } from 'h3'
import { requireAnyPermission } from '~/server/utils/auth/rbac'
import { parseQueryData } from '~/server/utils/validation'
import { financeApprovalRequestQuerySchema } from '~/shared/schemas'
import {
  getFinanceActor,
  listFinanceApprovalRequests,
} from '~/server/services/finance'

export default defineEventHandler(async (event) => {
  const auth = requireAnyPermission(event, [
    'payments.approve',
    'payments.refund',
  ])
  const query = parseQueryData(
    financeApprovalRequestQuerySchema,
    getQuery(event),
  )
  const actor = await getFinanceActor(auth)
  return listFinanceApprovalRequests(query, actor)
})
