/**
 * POST /api/v1/auth/login
 *
 * Validates credentials, applies a best-effort throttle, sets the signed
 * HTTP-only session cookie and returns the user with roles/permissions
 * and a CSRF token. The same generic error is returned for unknown email
 * and wrong password to avoid account enumeration.
 *
 * The `email` field accepts an email address or a phone number (any
 * common Nigerian format), since most parents sign in by phone.
 */
import {
  defineEventHandler,
  createError,
  getRequestIP,
  setResponseHeader,
  readBody,
} from 'h3'
import { and, eq, isNull } from 'drizzle-orm'
import { users } from '~/database/schema'
import { loginSchema } from '~/shared/schemas'
import { normalizePhone } from '~/shared/utils/phone'
import { verifyPassword } from '~/server/utils/auth/password'
import { issueSession } from '~/server/utils/auth/session-service'
import {
  signToken,
  MFA_CHALLENGE_TTL_SECONDS,
} from '~/server/utils/auth/tokens'
import { checkRateLimit, clearRateLimit } from '~/server/utils/auth/throttle'
import {
  CLEARED_LOGIN_FAILURES,
  evaluateAccountLock,
  nextFailureState,
} from '~/shared/utils/login-lock'
import { alertAdminsOfAccountLock } from '~/server/services/users'
import { writeAudit } from '~/server/utils/audit'
import { parseBody } from '~/server/utils/validation'

export default defineEventHandler(async (event) => {
  const data = parseBody(loginSchema, await readBody(event))

  const phone = data.email.includes('@') ? null : normalizePhone(data.email)
  const identifier = phone ?? data.email
  const ip = getRequestIP(event, { xForwardedFor: true }) ?? 'unknown'
  const throttleKey = `${ip}:${identifier}`
  const limit = await checkRateLimit(event, 'login', throttleKey)
  if (!limit.allowed) {
    setResponseHeader(event, 'Retry-After', limit.retryAfterSeconds)
    throw createError({
      statusCode: 429,
      statusMessage: 'Too Many Requests',
      message: 'Too many login attempts. Please try again later.',
    })
  }

  const { db } = await import('~/server/utils/db')
  const [user] = await db
    .select()
    .from(users)
    .where(
      and(
        phone ? eq(users.phone, phone) : eq(users.email, data.email),
        isNull(users.deletedAt),
      ),
    )
    .limit(1)

  const valid = user ? await verifyPassword(data.password, user.password) : false

  // Account lockout (§8 / §15): a locked account rejects even a correct
  // password until the window lapses or an administrator unlocks it.
  if (user) {
    const lock = evaluateAccountLock({
      failedLoginAttempts: user.failedLoginAttempts,
      lockedUntil: user.lockedUntil,
    })
    if (lock.locked) {
      setResponseHeader(event, 'Retry-After', lock.retryAfterSeconds)
      await writeAudit(event, {
        userId: user.id,
        action: 'auth.login.locked',
        resource: 'auth',
        resourceId: user.id,
        description: 'Login rejected: account is locked.',
      })
      throw createError({
        statusCode: 423,
        statusMessage: 'Locked',
        message: `This account is temporarily locked. Try again in ${Math.ceil(
          lock.retryAfterSeconds / 60,
        )} minute(s) or ask an administrator to unlock it.`,
      })
    }
  }

  if (!user || !valid || !user.isActive) {
    if (user) {
      const now = Date.now()
      const outcome = nextFailureState(
        {
          failedLoginAttempts: user.failedLoginAttempts,
          lockedUntil: user.lockedUntil,
        },
        now,
      )
      await db
        .update(users)
        .set({
          failedLoginAttempts: outcome.failedLoginAttempts,
          lockedUntil: outcome.lockedUntil,
          lastFailedLoginAt: new Date(now).toISOString(),
          updatedAt: new Date(now).toISOString(),
        })
        .where(eq(users.id, user.id))
      if (outcome.justLocked && outcome.lockedUntil) {
        await alertAdminsOfAccountLock({
          userId: user.id,
          name: user.name,
          email: user.email,
          lockedUntil: outcome.lockedUntil,
          attempts: outcome.failedLoginAttempts,
        })
      }
    }
    await writeAudit(event, {
      action: 'auth.login.failed',
      resource: 'auth',
      description: 'Failed login attempt.',
      metadata: { identifier },
    })
    throw createError({
      statusCode: 401,
      statusMessage: 'Unauthorized',
      message: 'Invalid sign-in details. Check your email or phone number and password.',
    })
  }

  await db
    .update(users)
    .set({
      lastLoginAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
      ...CLEARED_LOGIN_FAILURES,
    })
    .where(eq(users.id, user.id))

  // Second factor: do not create a session yet. The challenge token is
  // purpose-bound and short-lived; /auth/mfa/verify must validate a TOTP
  // (or recovery) code before any session is issued.
  if (user.mfaEnabled) {
    const challengeToken = await signToken(
      useRuntimeConfig(event).sessionSecret,
      { sub: user.id, rem: Boolean(data.remember) },
      { purpose: 'mfa', maxAgeSeconds: MFA_CHALLENGE_TTL_SECONDS },
    )
    await clearRateLimit(event, 'login', throttleKey)
    await writeAudit(event, {
      userId: user.id,
      action: 'auth.login.mfa_challenge',
      resource: 'auth',
      resourceId: user.id,
      description: 'Password verified; second factor required.',
    })
    return {
      mfaRequired: true as const,
      challengeToken,
      expiresInSeconds: MFA_CHALLENGE_TTL_SECONDS,
    }
  }

  const session = await issueSession(event, user.id, Boolean(data.remember))
  if (!session) {
    throw createError({
      statusCode: 403,
      message: 'Account is not active.',
    })
  }

  await clearRateLimit(event, 'login', throttleKey)
  await writeAudit(event, {
    userId: user.id,
    action: 'auth.login.success',
    resource: 'auth',
    resourceId: user.id,
    description: 'User signed in.',
  })

  return session
})
