/** GET /api/v1/users/invitations — invitation history (users.invite). */
import { defineEventHandler } from 'h3'
import { requirePermission } from '~/server/utils/auth/rbac'
import { listInvitations } from '~/server/services/invitations'

export default defineEventHandler(async (event) => {
  requirePermission(event, 'users.invite')
  return { data: await listInvitations() }
})
