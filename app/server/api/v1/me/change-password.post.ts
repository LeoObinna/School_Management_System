/**
 * POST /api/v1/me/change-password — self-service password change.
 *
 * Verifies the current password, stores the new hash, revokes every
 * existing session (other devices), then re-issues a session for the
 * caller so this request stays signed in.
 */
import {
  defineEventHandler,
  readBody,
  getRequestIP,
  setResponseHeader,
  createError,
} from 'h3'
import { requireUser } from '~/server/utils/auth/rbac'
import { parseBody } from '~/server/utils/validation'
import { changePasswordSchema } from '~/shared/schemas'
import { changeOwnPassword } from '~/server/services/users'
import { revokeAllSessions } from '~/server/utils/auth/revocation'
import { issueSession } from '~/server/utils/auth/session-service'
import { checkRateLimit } from '~/server/utils/auth/throttle'
import { writeAudit } from '~/server/utils/audit'

export default defineEventHandler(async (event) => {
  const auth = requireUser(event)

  // Throttle password guessing with a stolen session cookie.
  const ip = getRequestIP(event, { xForwardedFor: true }) ?? 'unknown'
  const limit = await checkRateLimit(
    event,
    'change-password',
    `${auth.user.id}:${ip}`,
  )
  if (!limit.allowed) {
    setResponseHeader(event, 'Retry-After', limit.retryAfterSeconds)
    throw createError({
      statusCode: 429,
      statusMessage: 'Too Many Requests',
      message: 'Too many attempts. Please try again later.',
    })
  }

  const data = parseBody(changePasswordSchema, await readBody(event))
  await changeOwnPassword(
    auth.user.id,
    data.currentPassword,
    data.password,
  )

  // Invalidate all existing sessions, then keep this browser signed in.
  await revokeAllSessions(event, auth.user.id)
  const session = await issueSession(event, auth.user.id, false)

  await writeAudit(event, {
    userId: auth.user.id,
    action: 'me.password.changed',
    resource: 'user',
    resourceId: auth.user.id,
    description: 'Changed own password; other sessions revoked.',
  })

  return {
    message: 'Password updated.',
    ...(session ? { session } : {}),
  }
})
