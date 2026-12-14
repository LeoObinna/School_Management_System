/** POST /api/v1/finance/payments/{id}/refunds — request a refund. */
import {
  defineEventHandler,
  getRouterParam,
  readBody,
  setResponseStatus,
} from 'h3'
import { requirePermission } from '~/server/utils/auth/rbac'
import { parseBody, parseInput } from '~/server/utils/validation'
import { idParamSchema, refundCreateSchema } from '~/shared/schemas'
import { requestRefund } from '~/server/services/refunds'
import { writeAudit } from '~/server/utils/audit'

export default defineEventHandler(async (event) => {
  const auth = requirePermission(event, 'payments.refund')
  const { id } = parseInput(idParamSchema, {
    id: getRouterParam(event, 'id'),
  })
  const data = parseBody(refundCreateSchema, await readBody(event))
  const result = await requestRefund(id, data, {
    userId: auth.user.id,
    canRefund: auth.permissions.includes('payments.refund'),
    canApprove: auth.permissions.includes('payments.approve'),
  })

  await writeAudit(event, {
    userId: auth.user.id,
    action: result.requiresApproval
      ? 'payment.refund_requested'
      : 'payment.refund',
    resource: 'payment_refund',
    resourceId: result.refund.id,
    description: result.requiresApproval
      ? `Requested approval to refund ${result.refund.amountKobo} kobo (${result.refund.reason}).`
      : `Refunded ${result.refund.amountKobo} kobo on payment ${result.refund.paymentId}.`,
  })

  setResponseStatus(event, result.requiresApproval ? 202 : 201)
  return result
})
