/** GET /api/v1/fee-heads — the unified bill's rows, with options. ?all=1 includes retired. */
import { defineEventHandler, getQuery } from 'h3'
import { requirePermission } from '~/server/utils/auth/rbac'
import { listFeeHeads } from '~/server/services/fee-heads'

export default defineEventHandler(async (event) => {
  const auth = requirePermission(event, 'fees.view')
  const all = getQuery(event).all === '1' && auth.permissions.includes('fees.manage_structure')
  return { data: await listFeeHeads({ includeInactive: all }) }
})
