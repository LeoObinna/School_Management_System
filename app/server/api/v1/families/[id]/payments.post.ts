/** POST /api/v1/families/:id/payments — one payment split oldest-first. */
import { defineEventHandler, getRouterParam, readBody, setResponseStatus } from 'h3'
import { requirePermission } from '~/server/utils/auth/rbac'
import { smsForbidden } from '~/server/utils/http-errors'
import { parseBody, parseInput } from '~/server/utils/validation'
import { familyPaymentSchema, idParamSchema } from '~/shared/schemas'
import { getFinanceActor } from '~/server/services/finance'
import { recordFamilyPayment } from '~/server/services/billing'
import { writeAudit } from '~/server/utils/audit'

export default defineEventHandler(async (event) => {
  const auth = requirePermission(event, 'payments.record')
  if (!auth.permissions.includes('families.view')) {
    throw smsForbidden('You do not have access to families.')
  }
  const { id } = parseInput(idParamSchema, { id: getRouterParam(event, 'id') })
  const data = parseBody(familyPaymentSchema, await readBody(event))
  const actor = await getFinanceActor(auth)
  const result = await recordFamilyPayment(id, data, actor)
  await writeAudit(event, {
    userId: auth.user.id,
    action: 'payment.family_record',
    resource: 'family',
    resourceId: id,
    description: `Recorded a family payment of ${result.recordedKobo} kobo across ${result.allocations.filter((a) => a.paymentId).length} invoice(s)${result.verified ? ', verified' : ''}${result.complete ? '' : ' (incomplete)'}.`,
  })
  setResponseStatus(event, 201)
  return result
})
