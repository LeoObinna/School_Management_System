/**
 * POST /api/v1/users/invitations
 *
 * Creates a single-use invitation for a private role. The raw token and
 * a ready-to-send accept URL are returned exactly once; only the token
 * hash is stored. Delivery through email/SMS shares the Phase 4 engine.
 */
import { defineEventHandler, getRequestURL, readBody } from 'h3'
import { requirePermission } from '~/server/utils/auth/rbac'
import { parseBody } from '~/server/utils/validation'
import { invitationCreateSchema } from '~/shared/schemas'
import { createInvitation } from '~/server/services/invitations'
import { writeAudit } from '~/server/utils/audit'

export default defineEventHandler(async (event) => {
  const auth = requirePermission(event, 'users.invite')
  const data = parseBody(invitationCreateSchema, await readBody(event))

  const created = await createInvitation(
    {
      email: data.email,
      phone: data.phone ?? null,
      roleIds: data.roleIds,
      campusId: data.campusId ?? null,
    },
    auth.user.id,
  )

  const acceptUrl = `${getRequestURL(event).origin}/accept-invitation?token=${encodeURIComponent(created.token)}`
  await writeAudit(event, {
    userId: auth.user.id,
    action: 'invitation.created',
    resource: 'user_invitation',
    resourceId: created.invitation.id,
    description: `Invitation created for ${created.invitation.email}.`,
    metadata: { roles: created.invitation.roles.map((role) => role.slug) },
  })

  return {
    ...created.invitation,
    token: created.token,
    acceptUrl,
    expiresInDays: 7,
  }
})
