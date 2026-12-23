/**
 * POST /api/v1/parents/me/children/:studentId/login-password
 *
 * Body: { newPassword }. A parent sets a new password for the login of a
 * young child they manage (crèche to Primary 3). The service checks the
 * link, the parent-managed flag and that the login is a pupil's alone.
 * The child's open sessions are signed out. The password is never logged.
 */
import { defineEventHandler, getRouterParam, readBody } from 'h3'
import { requirePermission } from '~/server/utils/auth/rbac'
import { resolveActorProfile } from '~/server/utils/auth/actor'
import { parseBody, parseInput } from '~/server/utils/validation'
import { adminResetPasswordSchema, idParamSchema } from '~/shared/schemas'
import { setManagedChildPassword } from '~/server/services/parents-self'
import { revokeAllSessions } from '~/server/utils/auth/revocation'
import { writeAudit } from '~/server/utils/audit'

export default defineEventHandler(async (event) => {
  const auth = requirePermission(event, 'students.view')
  const { id: studentId } = parseInput(idParamSchema, {
    id: getRouterParam(event, 'studentId'),
  })
  const { newPassword } = parseBody(adminResetPasswordSchema, await readBody(event))
  const actor = await resolveActorProfile(event, 'students.update')
  const { childUserId } = await setManagedChildPassword(actor, studentId, newPassword)
  await revokeAllSessions(event, childUserId)
  await writeAudit(event, {
    userId: auth.user.id,
    action: 'student.login.password_set_by_parent',
    resource: 'student',
    resourceId: studentId,
    description: 'A parent set a new password for their child’s login.',
  })
  return { message: 'Password updated.' }
})
