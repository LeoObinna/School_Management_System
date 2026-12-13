/**
 * POST /api/v1/approvals/:id/decision — approve or reject the current
 * step. Maker/checker separation and the required role are enforced by
 * the pure policy; the domain finaliser then updates the owning record.
 */
import { defineEventHandler, getRouterParam, readBody } from 'h3'
import { requirePermission } from '~/server/utils/auth/rbac'
import { parseBody, parseInput } from '~/server/utils/validation'
import { approvalDecisionBodySchema, idParamSchema } from '~/shared/schemas'
import { decideApproval } from '~/server/services/approvals'
import { writeAudit } from '~/server/utils/audit'

export default defineEventHandler(async (event) => {
  const auth = requirePermission(event, 'approvals.decide')
  const { id } = parseInput(idParamSchema, {
    id: getRouterParam(event, 'id'),
  })
  const input = parseBody(approvalDecisionBodySchema, await readBody(event))
  const detail = await decideApproval(id, {
    actorUserId: auth.user.id,
    actorRoleSlugs: auth.roles,
    decision: input.decision,
    notes: input.notes ?? null,
  })
  await writeAudit(event, {
    userId: auth.user.id,
    action: `approval.${input.decision}`,
    resource: detail.request.resourceType,
    resourceId: detail.request.resourceId,
    description: `${input.decision === 'approve' ? 'Approved' : 'Rejected'} ${detail.request.requestKind}.`,
  })
  return detail
})
