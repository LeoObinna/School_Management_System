/**
 * POST /api/v1/auth/invitations/accept
 *
 * Public endpoint: the invitee sets their name and password using the
 * single-use token. Accepting activates the account with the invited
 * roles; privileged roles are flagged as MFA-required.
 */
import {
  createError,
  defineEventHandler,
  getRequestIP,
  readBody,
  setResponseHeader,
} from 'h3'
import { parseBody } from '~/server/utils/validation'
import { invitationAcceptSchema } from '~/shared/schemas'
import { checkRateLimit } from '~/server/utils/auth/throttle'
import { acceptInvitation } from '~/server/services/invitations'
import { writeAudit } from '~/server/utils/audit'
import { visibleEmail } from '~/shared/utils/phone'

export default defineEventHandler(async (event) => {
  const data = parseBody(invitationAcceptSchema, await readBody(event))

  const ip = getRequestIP(event, { xForwardedFor: true }) ?? 'unknown'
  const limit = await checkRateLimit(event, 'invitation-accept', ip)
  if (!limit.allowed) {
    setResponseHeader(event, 'Retry-After', limit.retryAfterSeconds)
    throw createError({
      statusCode: 429,
      statusMessage: 'Too Many Requests',
      message: 'Too many attempts. Please try again later.',
    })
  }

  const result = await acceptInvitation({
    token: data.token,
    name: data.name,
    password: data.password,
  })

  await writeAudit(event, {
    userId: result.userId,
    action: 'invitation.accepted',
    resource: 'user',
    resourceId: result.userId,
    description: 'Invitation accepted; account activated.',
  })

  return {
    message: 'Your account is ready. You can now sign in.',
    // A phone-only account signs in with its phone number.
    email: visibleEmail(result.email) ?? 'your phone number',
  }
})
