/** GET /api/v1/security/staff-hours — gate hours reconciliation. */
import { defineEventHandler, getQuery } from 'h3'
import { requirePermission } from '~/server/utils/auth/rbac'
import { parseQueryData } from '~/server/utils/validation'
import { staffHoursQuerySchema } from '~/shared/schemas'
import { getStaffHoursReconciliation } from '~/server/services/staff-leave'

function defaultRange(): { from: string; to: string } {
  const to = new Date()
  const from = new Date(to.getTime() - 29 * 86_400_000)
  return {
    from: from.toISOString().slice(0, 10),
    to: to.toISOString().slice(0, 10),
  }
}

export default defineEventHandler(async (event) => {
  requirePermission(event, 'reports.view')
  const query = parseQueryData(staffHoursQuerySchema, getQuery(event))
  const fallback = defaultRange()
  return getStaffHoursReconciliation(
    query.from ?? fallback.from,
    query.to ?? fallback.to,
  )
})
