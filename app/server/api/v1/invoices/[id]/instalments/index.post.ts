/** POST /api/v1/invoices/{id}/instalments — generate a payment plan. */
import { defineEventHandler, getRouterParam, readBody, setResponseStatus } from 'h3'
import { requirePermission } from '~/server/utils/auth/rbac'
import { parseBody, parseInput } from '~/server/utils/validation'
import { idParamSchema, instalmentPlanCreateSchema } from '~/shared/schemas'
import {
  generateInvoiceInstalments,
  getFinanceActor,
} from '~/server/services/finance'
import { writeAudit } from '~/server/utils/audit'

export default defineEventHandler(async (event) => {
  const auth = requirePermission(event, 'invoices.instalments.manage')
  const { id } = parseInput(idParamSchema, {
    id: getRouterParam(event, 'id'),
  })
  const data = parseBody(instalmentPlanCreateSchema, await readBody(event))
  const actor = await getFinanceActor(auth)
  const instalments = await generateInvoiceInstalments(id, data, actor)
  await writeAudit(event, {
    userId: auth.user.id,
    action: 'invoice_instalments.generate',
    resource: 'invoice',
    resourceId: id,
    description: `Generated a ${data.count}-instalment plan for invoice ${id}.`,
  })
  setResponseStatus(event, 201)
  return instalments
})
