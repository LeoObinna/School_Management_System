/**
 * POST /api/v1/auth/forgot-password
 *
 * Issues a signed, single-purpose, 1-hour password-reset token bound to
 * the user's current password hash (so it is invalidated the moment the
 * password changes or it is used). When Resend email delivery is
 * configured the reset link is emailed; otherwise (local development)
 * the token is returned ONLY when the server-only `exposeResetTokens`
 * config is enabled.
 *
 * The response is identical whether or not the email exists.
 */
import {
  defineEventHandler,
  readBody,
  getRequestIP,
  getRequestURL,
  setResponseHeader,
  createError,
} from 'h3'
import { and, eq, isNull } from 'drizzle-orm'
import { users } from '~/database/schema'
import { forgotPasswordSchema } from '~/shared/schemas'
import type { MessageResponse } from '~/shared/types'
import { signToken, RESET_TOKEN_TTL_SECONDS } from '~/server/utils/auth/tokens'
import { passwordFingerprint } from '~/server/utils/auth/password'
import { checkRateLimit } from '~/server/utils/auth/throttle'
import { writeAudit } from '~/server/utils/audit'
import { parseBody } from '~/server/utils/validation'
import { getPublicSchoolSettings } from '~/server/services/school-settings'
import { sendEmail } from '~/server/utils/email/resend-client'
import { passwordResetEmail } from '~/server/utils/email/templates'

const GENERIC_MESSAGE =
  'If an account exists for that email, a reset link has been sent.'

/** Reads provider secrets from Cloudflare bindings or plain Node env. */
function readProviderEnv(event: Parameters<typeof getPublicSchoolSettings>[0]): {
  apiKey: string
  fromEmail: string
} {
  const cloudflareEnv = (
    event.context as { cloudflare?: { env?: Record<string, unknown> } }
  ).cloudflare?.env
  const apiKey =
    (cloudflareEnv?.RESEND_API_KEY as string | undefined)
    || process.env.RESEND_API_KEY
    || ''
  const fromEmail =
    (cloudflareEnv?.SEND_FROM_EMAIL as string | undefined)
    || process.env.SEND_FROM_EMAIL
    || ''
  return { apiKey, fromEmail }
}

export default defineEventHandler(async (event): Promise<
  MessageResponse & { resetToken?: string }
> => {
  // IP-based throttle: limit reset-email bombing / user enumeration
  // scans (5 requests per 15 minutes per IP, shared via EDGE_KV).
  const ip = getRequestIP(event, { xForwardedFor: true }) ?? 'unknown'
  const limit = await checkRateLimit(event, 'forgot-password', ip)
  if (!limit.allowed) {
    setResponseHeader(event, 'Retry-After', limit.retryAfterSeconds)
    throw createError({
      statusCode: 429,
      statusMessage: 'Too Many Requests',
      message: 'Too many reset requests. Please try again later.',
    })
  }

  const data = parseBody(forgotPasswordSchema, await readBody(event))
  const config = useRuntimeConfig(event)

  const { db } = await import('~/server/utils/db')
  const [user] = await db
    .select({ id: users.id, email: users.email, password: users.password })
    .from(users)
    .where(and(eq(users.email, data.email), isNull(users.deletedAt)))
    .limit(1)

  let resetToken: string | undefined
  if (user) {
    const fingerprint = await passwordFingerprint(user.password)
    resetToken = await signToken(
      config.sessionSecret,
      { sub: user.id, fp: fingerprint },
      { purpose: 'reset', maxAgeSeconds: RESET_TOKEN_TTL_SECONDS },
    )

    await writeAudit(event, {
      userId: user.id,
      action: 'auth.password_reset.requested',
      resource: 'auth',
      resourceId: user.id,
      description: 'Password reset requested.',
    })

    // Deliver the link when an email provider is configured. Failures
    // are swallowed (and logged without the token) so the response
    // never reveals whether the address exists.
    const { apiKey, fromEmail } = readProviderEnv(event)
    if (apiKey && fromEmail) {
      try {
        const settings = await getPublicSchoolSettings(event)
        const origin = getRequestURL(event).origin
        const resetUrl = `${origin}/auth/reset-password?token=${encodeURIComponent(resetToken)}&email=${encodeURIComponent(user.email)}`
        const template = passwordResetEmail(
          {
            schoolName: settings.name || 'School',
            motto: settings.motto || null,
            primaryColor: settings.primaryColor || '#1a237e',
            logoUrl: settings.logoKey
              ? `${origin}/api/v1/public/logo`
              : null,
          },
          resetUrl,
          Math.round(RESET_TOKEN_TTL_SECONDS / 60),
        )
        await sendEmail(apiKey, {
          from: fromEmail,
          to: [user.email],
          subject: template.subject,
          html: template.html,
          text: template.text,
        })
        await writeAudit(event, {
          userId: user.id,
          action: 'auth.password_reset.email_sent',
          resource: 'auth',
          resourceId: user.id,
          description: 'Password reset email sent.',
        })
      } catch (error) {
        console.error(
          '[forgot-password] reset email delivery failed:',
          error instanceof Error ? error.message : error,
        )
      }
    }
  }

  return {
    message: GENERIC_MESSAGE,
    ...(config.exposeResetTokens && resetToken ? { resetToken } : {}),
  }
})
