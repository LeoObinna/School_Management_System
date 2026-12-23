/**
 * POST /api/v1/invoices/{id}/void
 *
 * Body: { reason }. A draft, or an issued bill owing at most ₦50,000, is
 * voided at once; a larger issued bill is sent for a second person's
 * approval (security audit, December 2026).
 */
import { defineEventHandler, getRouterParam, readBody } from 'h3'
import { requirePermission } from '~/server/utils/auth/rbac'
import { parseBody, parseInput } from '~/server/utils/validation'
import { idParamSchema, invoiceVoidSchema } from '~/shared/schemas'
import {
  getFinanceActor,
  voidInvoice,
} from '~/server/services/finance'
import { writeAudit } from '~/server/utils/audit'

export default defineEventHandler(async (event) => {
  const auth = requirePermission(event, 'invoices.update')
  const { id } = parseInput(idParamSchema, {
    id: getRouterParam(event, 'id'),
  })
  const { reason } = parseBody(invoiceVoidSchema, await readBody(event))
  const actor = await getFinanceActor(auth)
  const result = await voidInvoice(id, actor, reason)
  await writeAudit(event, {
    userId: auth.user.id,
    action: result.requiresApproval ? 'invoice.void.requested' : 'invoice.void',
    resource: 'invoice',
    resourceId: id,
    description: result.requiresApproval
      ? `Asked for approval to void invoice ${id}.`
      : `Voided invoice ${result.invoice.invoiceNumber}.`,
    metadata: { reason },
  })
  return result
})
