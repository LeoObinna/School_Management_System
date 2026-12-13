/**
 * Credential-setup routing helpers (Phase 1).
 *
 * Invited/admin-reset accounts must replace their password, and
 * privileged roles must enroll a second factor, before the server will
 * answer any other API call. These helpers keep the client redirect in
 * step with that server rule. UX only — the Nitro middleware remains
 * authoritative.
 */
import type { AuthUser, RoleSlug } from '~/shared/types'
import { landingPathForRoles } from './portal'

/** The one page reachable while credential setup is incomplete. */
export const CREDENTIAL_SETUP_PATH = '/auth/secure-account'

type SetupFlags = Pick<
  AuthUser,
  'mustChangePassword' | 'mfaRequired' | 'mfaEnabled'
>

/** True while the account still owes a password change or an MFA method. */
export function needsCredentialSetup(user: SetupFlags | null): boolean {
  if (!user) return false
  if (user.mustChangePassword) return true
  return user.mfaRequired && !user.mfaEnabled
}

/** Post-login destination: forced setup first, then the role landing. */
export function postLoginPath(user: AuthUser, roles: RoleSlug[]): string {
  if (needsCredentialSetup(user)) {
    return CREDENTIAL_SETUP_PATH
  }
  return landingPathForRoles(roles)
}
