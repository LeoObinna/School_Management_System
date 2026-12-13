/**
 * POST /api/v1/auth/mfa/enroll
 *
 * Starts TOTP enrollment for the signed-in user: returns the shared
 * secret and otpauth:// URI for the authenticator app. The method stays
 * unconfirmed (and MFA stays disabled) until /auth/mfa/confirm succeeds.
 */
import { defineEventHandler } from 'h3'
import { requireUser } from '~/server/utils/auth/rbac'
import { beginMfaEnrollment } from '~/server/services/mfa'

export default defineEventHandler(async (event) => {
  const auth = requireUser(event)
  const enrollment = await beginMfaEnrollment(
    auth.user.id,
    auth.user.email,
    useRuntimeConfig(event).sessionSecret,
  )
  return enrollment
})
