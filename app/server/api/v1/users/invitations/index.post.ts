/**
 * POST /api/v1/users/invitations
 *
 * Creates a single-use invitation for a private role. The raw token and
 * a ready-to-send accept URL are returned exactly once; only the token
 * hash is stored. Delivery through email/SMS shares the Phase 4 engine.
 *
 * When the address already has an account and the caller can also
 * manage users (users.update), the roles are added to that account and
 * the named record is linked, instead of the request failing. This is
 * how a staff member who is also a parent keeps one login.
 */
import { defineEventHandler, getRequestURL, readBody } from 'h3'
import { requirePermission } from '~/server/utils/auth/rbac'
import { assertCanAssignRoles } from '~/server/utils/auth/account-guard'
import { hasPermission } from '~/server/utils/auth/permissions'
import { revokeAllSessions } from '~/server/utils/auth/revocation'
import { parseBody } from '~/server/utils/validation'
import { invitationCreateSchema } from '~/shared/schemas'
import { createInvitation } from '~/server/services/invitations'
import { writeAudit } from '~/server/utils/audit'

export default defineEventHandler(async (event) => {
  const auth = requirePermission(event, 'users.invite')
  const data = parseBody(invitationCreateSchema, await readBody(event))
  // Inviting someone as admin, owner or super admin needs the owner.
  await assertCanAssignRoles(auth, data.roleIds)

  const created = await createInvitation(
    {
      email: data.email,
      phone: data.phone ?? null,
      roleIds: data.roleIds,
      campusId: data.campusId ?? null,
      targetStudentId: data.targetStudentId ?? null,
      targetParentId: data.targetParentId ?? null,
      targetTeacherId: data.targetTeacherId ?? null,
      targetStaffProfileId: data.targetStaffProfileId ?? null,
    },
    auth.user.id,
    { canGrantExistingAccount: hasPermission(auth, 'users.update') },
  )

  if (created.kind === 'granted') {
    // New roles change the grant set: the next request re-authenticates.
    if (created.addedRoles.length > 0) {
      await revokeAllSessions(event, created.userId)
    }
    await writeAudit(event, {
      userId: auth.user.id,
      action: 'user.roles.grant',
      resource: 'user',
      resourceId: created.userId,
      description: `Added ${created.addedRoles.map((role) => role.slug).join(', ') || 'no new roles'} to the existing account ${created.email}.`,
      metadata: {
        roles: created.addedRoles.map((role) => role.slug),
        linked: created.linked,
      },
    })
    return {
      existingAccount: true,
      userId: created.userId,
      email: created.email,
      addedRoles: created.addedRoles,
      linked: created.linked,
      message:
        created.addedRoles.length > 0
          ? 'This person already has an account. The new role was added to it; they sign in as before.'
          : created.linked.length > 0
            ? 'This person already has these roles. Their record is now linked to the account.'
            : 'This person already has an account with these roles. Nothing changed.',
    }
  }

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
    existingAccount: false,
    ...created.invitation,
    token: created.token,
    acceptUrl,
    expiresInDays: 7,
  }
})
