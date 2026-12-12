/** POST /api/v1/invoices/{id}/adjustments — write-off / correction. */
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
  invoiceAdjustmentCreateSchema,
} from '~/shared/schemas'
import {
  getFinanceActor,
  requestInvoiceAdjustment,
} from '~/server/services/finance'
import { writeAudit } from '~/server/utils/audit'

export default defineEventHandler(async (event) => {
  const auth = requirePermission(event, 'invoices.update')
  const { id } = parseInput(idParamSchema, {
    id: getRouterParam(event, 'id'),
  })
  const data = parseBody(
    invoiceAdjustmentCreateSchema,
    await readBody(event),
  )
  const actor = await getFinanceActor(auth)
  const result = await requestInvoiceAdjustment(id, data, actor)

  if (result.requiresApproval) {
    await writeAudit(event, {
      userId: auth.user.id,
      action: 'invoice.adjustment_requested',
      resource: 'finance_approval_request',
      resourceId: result.request.id,
      description: `Requested approval for a ${data.amount} adjustment: ${data.reason}`,
    })
    setResponseStatus(event, 202)
    return result
  }

  await writeAudit(event, {
    userId: auth.user.id,
    action: 'invoice.adjust',
    resource: 'invoice',
    resourceId: result.invoice.id,
    description: `Applied a ${data.amount} adjustment: ${data.reason}`,
  })
  return result
})
