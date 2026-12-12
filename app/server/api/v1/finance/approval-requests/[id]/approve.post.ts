/** POST /api/v1/finance/approval-requests/{id}/approve */
import { defineEventHandler, getRouterParam, readBody } from 'h3'
import { requirePermission } from '~/server/utils/auth/rbac'
import { parseBody, parseInput } from '~/server/utils/validation'
import {
  financeApprovalApproveSchema,
  idParamSchema,
} from '~/shared/schemas'
import {
  approveFinanceRequest,
  getFinanceActor,
} from '~/server/services/finance'
import { writeAudit } from '~/server/utils/audit'

export default defineEventHandler(async (event) => {
  const auth = requirePermission(event, 'payments.approve')
  const { id } = parseInput(idParamSchema, {
    id: getRouterParam(event, 'id'),
  })
  const data = parseBody(
    financeApprovalApproveSchema,
    (await readBody(event)) ?? {},
  )
  const actor = await getFinanceActor(auth)
  const request = await approveFinanceRequest(id, data, actor)
  await writeAudit(event, {
    userId: auth.user.id,
    action: 'finance_approval.approve',
    resource: 'finance_approval_request',
    resourceId: request.id,
    description: `Approved ${request.type} of ${request.amount}.`,
  })
  return request
})
