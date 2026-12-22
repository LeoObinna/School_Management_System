/** POST /api/v1/students/:id/bill-extras — bill sizes and services due but not yet charged. */
import { defineEventHandler, getRouterParam, readBody } from 'h3'
import { requirePermission } from '~/server/utils/auth/rbac'
import { parseBody, parseInput } from '~/server/utils/validation'
import { idParamSchema, studentExtrasBillSchema } from '~/shared/schemas'
import { getFinanceActor } from '~/server/services/finance'
import { billStudentExtras } from '~/server/services/billing'
import { writeAudit } from '~/server/utils/audit'

export default defineEventHandler(async (event) => {
  const auth = requirePermission(event, 'invoices.create')
  const { id } = parseInput(idParamSchema, { id: getRouterParam(event, 'id') })
  const data = parseBody(studentExtrasBillSchema, await readBody(event))
  if (data.issue && !auth.permissions.includes('invoices.update')) data.issue = false
  const actor = await getFinanceActor(auth)
  const result = await billStudentExtras(id, data, actor, event)
  const invoice = result.created[0]
  if (!result.dryRun && invoice?.invoiceNumber) {
    await writeAudit(event, {
      userId: auth.user.id,
      action: 'invoice.extras',
      resource: 'invoice',
      resourceId: invoice.invoiceId ?? id,
      description: `Billed sizes and services on ${invoice.invoiceNumber} for ${invoice.studentName}.`,
    })
  }
  return result
})
