/** GET /api/v1/approvals — approval inbox (shared trail). */
import { defineEventHandler, getQuery } from 'h3'
import { requirePermission } from '~/server/utils/auth/rbac'
import { parseQueryData } from '~/server/utils/validation'
import { approvalListQuerySchema } from '~/shared/schemas'
import { listApprovalRequests } from '~/server/services/approvals'

export default defineEventHandler(async (event) => {
  requirePermission(event, 'approvals.view')
  const query = parseQueryData(approvalListQuerySchema, getQuery(event))
  return listApprovalRequests(query)
})
