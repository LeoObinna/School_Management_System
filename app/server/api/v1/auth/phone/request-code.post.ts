/**
 * POST /api/v1/auth/phone/request-code
 *
 * Public. Sends a one-time sign-in code by SMS to a registered number
 * (an account or a pending invitation). The reply never says whether the
 * number is registered.
 */
import { createError, defineEventHandler, getRequestIP, readBody, setResponseHeader } from 'h3'
import { parseBody } from '~/server/utils/validation'
import { phoneCodeRequestSchema } from '~/shared/schemas'
import { checkRateLimit } from '~/server/utils/auth/throttle'
import { requestPhoneCode } from '~/server/services/phone-login'
import { writeAudit } from '~/server/utils/audit'

export default defineEventHandler(async (event) => {
  const data = parseBody(phoneCodeRequestSchema, await readBody(event))

  const ip = getRequestIP(event, { xForwardedFor: true }) ?? 'unknown'
  const limit = await checkRateLimit(event, 'phone-code', ip)
  if (!limit.allowed) {
    setResponseHeader(event, 'Retry-After', limit.retryAfterSeconds)
    throw createError({
      statusCode: 429,
      statusMessage: 'Too Many Requests',
      message: 'Too many code requests. Please try again later.',
    })
  }

  const result = await requestPhoneCode(event, data.phone)
  if (result.sent) {
    await writeAudit(event, {
      userId: result.auditUserId ?? null,
      action: 'auth.phone_code.sent',
      resource: 'auth',
      description: 'Phone sign-in code sent.',
    })
  }
  return {
    message: result.message,
    ...(result.devCode ? { devCode: result.devCode } : {}),
  }
})
