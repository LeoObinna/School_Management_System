/**
 * POST /api/v1/auth/mfa/enroll
 *
 * Starts TOTP enrollment for the signed-in user: returns the shared
 * secret and otpauth:// URI for the authenticator app. The method stays
 * unconfirmed (and MFA stays disabled) until /auth/mfa/confirm succeeds.
 *
 * The QR image is rendered server-side with the Workers-safe SVG helper so
 * the browser never bundles a QR encoder and the secret is not handed to a
 * third-party script.
 */
import { defineEventHandler } from 'h3'
import { requireUser } from '~/server/utils/auth/rbac'
import { beginMfaEnrollment } from '~/server/services/mfa'
import { renderQrSvg } from '~/server/utils/qr/render'

export default defineEventHandler(async (event) => {
  const auth = requireUser(event)
  const enrollment = await beginMfaEnrollment(
    auth.user.id,
    auth.user.email,
    useRuntimeConfig(event).sessionSecret,
  )
  return {
    ...enrollment,
    qrSvg: await renderQrSvg(enrollment.otpauthUri, 220),
  }
})
