/**
 * POST /api/v1/finance/ledger/repair
 *
 * Body: { apply?: boolean }. Without `apply` it only previews what is
 * missing from the books. With `apply: true` it records the missing
 * journals (see server/services/ledger-repair.ts). Safe to run again.
 * Owner and admin only (`payments.approve`). Logged with counts only.
 */
import { defineEventHandler, readBody } from 'h3'
import { z } from 'zod'
import { requirePermission } from '~/server/utils/auth/rbac'
import { parseBody } from '~/server/utils/validation'
import { repairLegacyLedger } from '~/server/services/ledger-repair'
import { writeAudit } from '~/server/utils/audit'

const bodySchema = z.object({ apply: z.boolean().optional() })

export default defineEventHandler(async (event) => {
  const auth = requirePermission(event, 'payments.approve')
  const { apply } = parseBody(bodySchema, (await readBody(event)) ?? {})
  const result = await repairLegacyLedger({ dryRun: !apply, actorId: auth.user.id })
  if (apply) {
    await writeAudit(event, {
      userId: auth.user.id,
      action: 'ledger.repair',
      resource: 'ledger',
      description: `Recorded ${result.charges.count} missing charge(s), ${result.payments.count} payment(s) and ${result.voids.count} void reversal(s).`,
    })
  }
  return result
})
