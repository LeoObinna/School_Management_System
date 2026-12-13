/**
 * POST /api/v1/auth/mfa/verify
 *
 * Second login step. Verifies the short-lived challenge token from
 * /auth/login, then a TOTP or recovery code, and only then issues the
 * session. The challenge token carries no authority by itself.
 */
import {
  createError,
  defineEventHandler,
  getRequestIP,
  readBody,
  setResponseHeader,
} from 'h3'
import { and, eq, isNull } from 'drizzle-orm'
import { users } from '~/database/schema'
import { parseBody } from '~/server/utils/validation'
import { mfaChallengeVerifySchema } from '~/shared/schemas'
import { verifyToken } from '~/server/utils/auth/tokens'
import { issueSession } from '~/server/utils/auth/session-service'
import { checkRateLimit } from '~/server/utils/auth/throttle'
import { verifyMfaChallenge } from '~/server/services/mfa'
import { writeAudit } from '~/server/utils/audit'

export default defineEventHandler(async (event) => {
  const data = parseBody(mfaChallengeVerifySchema, await readBody(event))
  const config = useRuntimeConfig(event)

  const claims = await verifyToken(
    config.sessionSecret,
    data.challengeToken,
    'mfa',
  )
  if (!claims) {
    throw createError({
      statusCode: 401,
      statusMessage: 'Unauthorized',
      message: 'This sign-in attempt has expired. Please sign in again.',
    })
  }

  const ip = getRequestIP(event, { xForwardedFor: true }) ?? 'unknown'
  const limit = await checkRateLimit(event, 'mfa', `${ip}:${claims.sub}`)
  if (!limit.allowed) {
    setResponseHeader(event, 'Retry-After', limit.retryAfterSeconds)
    throw createError({
      statusCode: 429,
      statusMessage: 'Too Many Requests',
      message: 'Too many verification attempts. Please try again later.',
    })
  }

  const { db } = await import('~/server/utils/db')
  const [user] = await db
    .select({
      id: users.id,
      isActive: users.isActive,
      deletedAt: users.deletedAt,
    })
    .from(users)
    .where(and(eq(users.id, claims.sub), isNull(users.deletedAt)))
    .limit(1)
  if (!user || !user.isActive) {
    throw createError({ statusCode: 401, message: 'Unauthorized' })
  }

  const valid = await verifyMfaChallenge(
    user.id,
    data.code,
    config.sessionSecret,
  )
  if (!valid) {
    await writeAudit(event, {
      userId: user.id,
      action: 'auth.mfa.failed',
      resource: 'auth',
      resourceId: user.id,
      description: 'Invalid second-factor code.',
    })
    throw createError({
      statusCode: 401,
      statusMessage: 'Unauthorized',
      message: 'That code is not valid. Try the current code or a recovery code.',
    })
  }

  const session = await issueSession(
    event,
    user.id,
    Boolean(data.remember ?? claims.rem),
  )
  if (!session) {
    throw createError({ statusCode: 401, message: 'Unauthorized' })
  }

  await writeAudit(event, {
    userId: user.id,
    action: 'auth.login.success',
    resource: 'auth',
    resourceId: user.id,
    description: 'User signed in with a second factor.',
  })
  return session
})
