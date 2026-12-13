/**
 * POST /api/v1/auth/change-password
 *
 * Self-service password change. It also clears the forced-change flag so
 * an invited account can start using the portal. Every other session is
 * revoked after the change; the current device receives a fresh session.
 */
import { defineEventHandler, readBody } from 'h3'
import { eq } from 'drizzle-orm'
import { users } from '~/database/schema'
import { requireUser } from '~/server/utils/auth/rbac'
import { parseBody } from '~/server/utils/validation'
import { changePasswordSchema } from '~/shared/schemas'
import { hashPassword, verifyPassword } from '~/server/utils/auth/password'
import { issueSession } from '~/server/utils/auth/session-service'
import { revokeAllSessions } from '~/server/utils/auth/revocation'
import { writeAudit } from '~/server/utils/audit'
import { smsConflict, smsNotFound } from '~/server/utils/http-errors'

export default defineEventHandler(async (event) => {
  const auth = requireUser(event)
  const data = parseBody(changePasswordSchema, await readBody(event))

  const { db } = await import('~/server/utils/db')
  const [user] = await db
    .select({ id: users.id, password: users.password })
    .from(users)
    .where(eq(users.id, auth.user.id))
    .limit(1)
  if (!user) {
    throw smsNotFound('User not found.')
  }

  const currentValid = await verifyPassword(data.currentPassword, user.password)
  if (!currentValid) {
    throw smsConflict('Your current password is incorrect.')
  }
  if (data.currentPassword === data.password) {
    throw smsConflict('Choose a password different from the current one.')
  }

  const now = new Date().toISOString()
  await db
    .update(users)
    .set({
      password: await hashPassword(data.password),
      mustChangePassword: false,
      passwordChangedAt: now,
      updatedAt: now,
    })
    .where(eq(users.id, user.id))

  await revokeAllSessions(event, user.id)
  await writeAudit(event, {
    userId: user.id,
    action: 'auth.password.changed',
    resource: 'auth',
    resourceId: user.id,
    description: 'User changed their password; other sessions revoked.',
  })

  const session = await issueSession(event, user.id, false)
  if (!session) {
    throw smsNotFound('User not found.')
  }
  return session
})
