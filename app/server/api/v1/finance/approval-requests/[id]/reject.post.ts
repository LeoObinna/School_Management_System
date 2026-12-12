/** POST /api/v1/finance/approval-requests/{id}/reject */
import { defineEventHandler, getRouterParam, readBody } from 'h3'
import { requirePermission } from '~/server/utils/auth/rbac'
import { parseBody, parseInput } from '~/server/utils/validation'
import {
  financeApprovalRejectSchema,
  idParamSchema,
} from '~/shared/schemas'
import {
  getFinanceActor,
  rejectFinanceRequest,
} from '~/server/services/finance'
import { writeAudit } from '~/server/utils/audit'

export default defineEventHandler(async (event) => {
  const auth = requirePermission(event, 'payments.approve')
  const { id } = parseInput(idParamSchema, {
    id: getRouterParam(event, 'id'),
  })
  const data = parseBody(
    financeApprovalRejectSchema,
    await readBody(event),
  )
  const actor = await getFinanceActor(auth)
  const request = await rejectFinanceRequest(id, data, actor)
  await writeAudit(event, {
    userId: auth.user.id,
    action: 'finance_approval.reject',
    resource: 'finance_approval_request',
    resourceId: request.id,
    description: `Rejected ${request.type}: ${data.reason}`,
  })
  return request
})
