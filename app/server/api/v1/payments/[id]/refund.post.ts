/** POST /api/v1/payments/{id}/refund */
import {
  defineEventHandler,
  getRouterParam,
  readBody,
  setResponseStatus,
} from 'h3'
import { requirePermission } from '~/server/utils/auth/rbac'
import { parseBody, parseInput } from '~/server/utils/validation'
import {
  idParamSchema,
  paymentRefundSchema,
} from '~/shared/schemas'
import {
  getFinanceActor,
  refundPayment,
} from '~/server/services/finance'
import { writeAudit } from '~/server/utils/audit'

export default defineEventHandler(async (event) => {
  const auth = requirePermission(event, 'payments.refund')
  const { id } = parseInput(idParamSchema, {
    id: getRouterParam(event, 'id'),
  })
  const data = parseBody(paymentRefundSchema, await readBody(event))
  const actor = await getFinanceActor(auth)
  const result = await refundPayment(id, data, actor)

  if (result.requiresApproval) {
    await writeAudit(event, {
      userId: auth.user.id,
      action: 'payment.refund_requested',
      resource: 'finance_approval_request',
      resourceId: result.request.id,
      description: `Requested approval to refund ${result.request.amount} (${result.request.reason}).`,
    })
    setResponseStatus(event, 202)
    return result
  }

  await writeAudit(event, {
    userId: auth.user.id,
    action: 'payment.refund',
    resource: 'payment',
    resourceId: result.payment.id,
    description: `Refunded ${result.payment.amount} (${result.payment.paymentReference}).`,
  })
  return result
})
