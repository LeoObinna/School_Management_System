/** POST /api/v1/users/invitations/:id/revoke — cancel a pending invite. */
import { defineEventHandler, getRouterParam } from 'h3'
import { requirePermission } from '~/server/utils/auth/rbac'
import { parseInput } from '~/server/utils/validation'
import { idParamSchema } from '~/shared/schemas'
import { revokeInvitation } from '~/server/services/invitations'
import { writeAudit } from '~/server/utils/audit'

export default defineEventHandler(async (event) => {
  const auth = requirePermission(event, 'users.invite')
  const { id } = parseInput(idParamSchema, { id: getRouterParam(event, 'id') })
  await revokeInvitation(id)
  await writeAudit(event, {
    userId: auth.user.id,
    action: 'invitation.revoked',
    resource: 'user_invitation',
    resourceId: id,
    description: 'Invitation revoked.',
  })
  return { message: 'Invitation revoked.' }
})
