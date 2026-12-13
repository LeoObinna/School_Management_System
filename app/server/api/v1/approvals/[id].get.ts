/** GET /api/v1/approvals/:id — one request with its ordered steps. */
import { defineEventHandler, getRouterParam } from 'h3'
import { requirePermission } from '~/server/utils/auth/rbac'
import { parseInput } from '~/server/utils/validation'
import { idParamSchema } from '~/shared/schemas'
import { getApprovalDetail } from '~/server/services/approvals'

export default defineEventHandler(async (event) => {
  requirePermission(event, 'approvals.view')
  const { id } = parseInput(idParamSchema, {
    id: getRouterParam(event, 'id'),
  })
  return getApprovalDetail(id)
})
