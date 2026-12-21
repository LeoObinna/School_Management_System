/**
 * Global auth middleware (runs before every Nitro route).
 *
 * 1. Attaches the verified auth context (user/roles/permissions) when a
 *    valid session cookie is present. Invalid/expired -> anonymous.
 * 2. Enforces double-submit CSRF protection on state-changing /api
 *    requests that carry a session cookie. Unauthenticated endpoints
 *    (login, forgot/reset password) carry no ambient authority and are
 *    therefore exempt; a valid session plus a missing/mismatched token
 *    is rejected before the handler runs.
 */
import { defineEventHandler, getRequestHeader, getRequestURL, createError } from 'h3'
import { loadAuthContext } from '../utils/auth/context'
import { deriveCsrfToken } from '../utils/auth/tokens'
import { getSessionToken, CSRF_HEADER } from '../utils/auth/cookies'
import { timingSafeEqual, base64UrlToBytes } from '../utils/auth/encoding'

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS'])

/**
 * Endpoints reachable while an account must still complete credential
 * setup. Everything else under /api is denied so an invited account can
 * never use the portal with its initial password or without its required
 * second factor.
 */
const CREDENTIAL_SETUP_PATHS = new Set([
  '/api/v1/auth/change-password',
  '/api/v1/auth/logout',
  '/api/v1/auth/me',
  '/api/v1/auth/mfa/enroll',
  '/api/v1/auth/mfa/confirm',
])

/**
 * Entry points that authenticate with their own credential (password,
 * challenge token, reset token or invitation token) and therefore never
 * rely on ambient session authority. They are CSRF-exempt even when a
 * stale-but-valid session cookie is attached: otherwise a user holding
 * an old session cookie and no CSRF cookie could never sign in again.
 */
const CSRF_EXEMPT_PATHS = new Set([
  '/api/v1/auth/login',
  '/api/v1/auth/logout',
  '/api/v1/auth/forgot-password',
  '/api/v1/auth/reset-password',
  '/api/v1/auth/mfa/verify',
  '/api/v1/auth/invitations/accept',
  '/api/v1/auth/phone/request-code',
  '/api/v1/auth/phone/verify-code',
  '/api/v1/auth/phone/set-password',
])

/**
 * Paths the credential-setup guard lets through. The setup endpoints are
 * obviously included; entry endpoints are included because they
 * authenticate with their own credential and grant no new authority.
 * Without this, a flagged user whose stale session cookie is still
 * attached could neither sign in nor clear the session — the login POST
 * was rejected with 403 before it could issue anything.
 */
const SETUP_ALLOWED_PATHS = new Set([
  ...CREDENTIAL_SETUP_PATHS,
  ...CSRF_EXEMPT_PATHS,
])

export default defineEventHandler(async (event) => {
  const auth = await loadAuthContext(event)
  if (!auth) {
    return
  }

  const method = event.method.toUpperCase()
  const pathname = getRequestURL(event).pathname

  if (pathname.startsWith('/api/')) {
    if (auth.user.mustChangePassword && !SETUP_ALLOWED_PATHS.has(pathname)) {
      throw createError({
        statusCode: 403,
        statusMessage: 'Password change required',
        message: 'You must change your password before continuing.',
        data: { code: 'PASSWORD_CHANGE_REQUIRED' },
      })
    }
    if (
      auth.user.mfaRequired &&
      !auth.user.mfaEnabled &&
      !SETUP_ALLOWED_PATHS.has(pathname)
    ) {
      throw createError({
        statusCode: 403,
        statusMessage: 'Two-factor enrollment required',
        message: 'Your role requires two-factor authentication.',
        data: { code: 'MFA_ENROLLMENT_REQUIRED' },
      })
    }
  }

  const isApiMutation =
    pathname.startsWith('/api/') && !SAFE_METHODS.has(method)

  if (!isApiMutation || CSRF_EXEMPT_PATHS.has(pathname)) {
    return
  }

  // Ambient session present on a mutating request: require a matching
  // double-submit CSRF token.
  const sessionToken = getSessionToken(event)
  if (!sessionToken) {
    return
  }

  const provided = getRequestHeader(event, CSRF_HEADER)
  const expected = await deriveCsrfToken(
    useRuntimeConfig(event).sessionSecret,
    auth.sessionId,
  )

  let matches = false
  if (provided) {
    try {
      matches = timingSafeEqual(
        base64UrlToBytes(provided),
        base64UrlToBytes(expected),
      )
    } catch {
      matches = false
    }
  }

  if (!matches) {
    throw createError({
      statusCode: 403,
      statusMessage: 'Forbidden',
      message: 'CSRF token missing or invalid.',
    })
  }
})
