/**
 * POST /api/v1/auth/mfa/disable
 *
 * Disables TOTP after confirming the account password. Roles that
 * require a second factor cannot disable it; an administrator must
 * change the account's MFA requirement first.
 */
import { defineEventHandler, readBody } from 'h3'
import { eq } from 'drizzle-orm'
import { users } from '~/database/schema'
import { requireUser } from '~/server/utils/auth/rbac'
import { parseBody } from '~/server/utils/validation'
import { mfaDisableSchema } from '~/shared/schemas'
import { verifyPassword } from '~/server/utils/auth/password'
import { disableMfa } from '~/server/services/mfa'
import { writeAudit } from '~/server/utils/audit'
import { smsConflict, smsForbidden } from '~/server/utils/http-errors'

export default defineEventHandler(async (event) => {
  const auth = requireUser(event)
  const { password } = parseBody(mfaDisableSchema, await readBody(event))

  if (auth.user.mfaRequired) {
    throw smsForbidden(
      'Your role requires two-factor authentication. Contact an administrator to change this requirement.',
    )
  }

  const { db } = await import('~/server/utils/db')
  const [user] = await db
    .select({ password: users.password })
    .from(users)
    .where(eq(users.id, auth.user.id))
    .limit(1)
  if (!user || !(await verifyPassword(password, user.password))) {
    throw smsConflict('Your password is incorrect.')
  }

  await disableMfa(auth.user.id)
  await writeAudit(event, {
    userId: auth.user.id,
    action: 'auth.mfa.disabled',
    resource: 'auth',
    resourceId: auth.user.id,
    description: 'Two-factor authentication disabled.',
  })
  return { message: 'Two-factor authentication disabled.' }
})
