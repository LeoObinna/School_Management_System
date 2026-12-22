/** POST /api/v1/invoices/bulk-charge — one-off charge or opening balance. */
import { defineEventHandler, readBody } from 'h3'
import { requirePermission } from '~/server/utils/auth/rbac'
import { parseBody } from '~/server/utils/validation'
import { chargeRunSchema } from '~/shared/schemas'
import { getFinanceActor } from '~/server/services/finance'
import { runCharges } from '~/server/services/billing'
import { writeAudit } from '~/server/utils/audit'

export default defineEventHandler(async (event) => {
  const auth = requirePermission(event, 'invoices.create')
  const data = parseBody(chargeRunSchema, await readBody(event))
  if (data.issue && !auth.permissions.includes('invoices.update')) {
    data.issue = false
  }
  const actor = await getFinanceActor(auth)
  const result = await runCharges(data, actor, event)
  if (!result.dryRun && result.created.length > 0) {
    await writeAudit(event, {
      userId: auth.user.id,
      action: data.kind === 'opening_balance' ? 'invoice.opening_balance' : 'invoice.bulk_charge',
      resource: 'invoice',
      resourceId: data.termId ?? data.sessionId,
      description: `${data.kind === 'opening_balance' ? 'Opening balance' : 'Charge'} “${data.description}”: ${result.created.length} invoice(s), ${result.skipped.length} skipped, ${result.failed.length} failed.`,
    })
  }
  return result
})
