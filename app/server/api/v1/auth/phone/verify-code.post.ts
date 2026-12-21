/**
 * POST /api/v1/auth/phone/verify-code
 *
 * Public. Checks a phone sign-in code. For a pending invitation this
 * creates the account. Returns a 15-minute token that can only set a
 * password (POST /auth/phone/set-password); no session is issued here.
 */
import { createError, defineEventHandler, getRequestIP, readBody, setResponseHeader } from 'h3'
import { parseBody } from '~/server/utils/validation'
import { phoneCodeVerifySchema } from '~/shared/schemas'
import { checkRateLimit } from '~/server/utils/auth/throttle'
import { verifyPhoneCode } from '~/server/services/phone-login'
import { writeAudit } from '~/server/utils/audit'

export default defineEventHandler(async (event) => {
  const data = parseBody(phoneCodeVerifySchema, await readBody(event))

  const ip = getRequestIP(event, { xForwardedFor: true }) ?? 'unknown'
  const limit = await checkRateLimit(event, 'phone-verify', ip)
  if (!limit.allowed) {
    setResponseHeader(event, 'Retry-After', limit.retryAfterSeconds)
    throw createError({
      statusCode: 429,
      statusMessage: 'Too Many Requests',
      message: 'Too many attempts. Please try again later.',
    })
  }

  const result = await verifyPhoneCode(event, data.phone, data.code, data.name)
  await writeAudit(event, {
    userId: result.userId,
    action: result.newAccount ? 'invitation.accepted' : 'auth.phone_code.verified',
    resource: 'user',
    resourceId: result.userId,
    description: result.newAccount
      ? 'Invitation accepted by phone code; account created.'
      : 'Phone sign-in code verified.',
  })
  return {
    token: result.token,
    expiresInSeconds: result.expiresInSeconds,
    name: result.name,
    newAccount: result.newAccount,
  }
})
