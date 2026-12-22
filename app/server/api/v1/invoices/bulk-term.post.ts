/** POST /api/v1/invoices/bulk-term — bill a term for one or more classes. */
import { defineEventHandler, readBody } from 'h3'
import { requirePermission } from '~/server/utils/auth/rbac'
import { parseBody } from '~/server/utils/validation'
import { termBillingRunSchema } from '~/shared/schemas'
import { getFinanceActor } from '~/server/services/finance'
import { runTermBilling } from '~/server/services/billing'
import { writeAudit } from '~/server/utils/audit'

export default defineEventHandler(async (event) => {
  const auth = requirePermission(event, 'invoices.create')
  const data = parseBody(termBillingRunSchema, await readBody(event))
  if (data.issue && !auth.permissions.includes('invoices.update')) {
    data.issue = false
  }
  const actor = await getFinanceActor(auth)
  const result = await runTermBilling(data, actor, event)
  if (!result.dryRun && result.created.length > 0) {
    await writeAudit(event, {
      userId: auth.user.id,
      action: 'invoice.bulk_term',
      resource: 'invoice',
      resourceId: data.termId,
      description: `Term billing: ${result.created.length} invoice(s) ${data.issue ? 'issued' : 'drafted'}, ${result.skipped.length} skipped, ${result.failed.length} failed.`,
    })
  }
  return result
})
