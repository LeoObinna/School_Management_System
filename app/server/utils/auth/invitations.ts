/**
 * Invitation token primitives.
 *
 * The raw token is returned once to the inviter (for the email/SMS link)
 * and never stored. Only its SHA-256 hash is persisted, so a database
 * leak cannot be replayed into account creation. Tokens are single-use
 * and expire after {@link INVITATION_TTL_DAYS}.
 */
import { randomToken, utf8ToBytes } from './encoding'
import { encodeBase32 } from './totp'

export const INVITATION_TTL_DAYS = 7

export function createInvitationToken(): string {
  return randomToken(32).token
}

export async function hashInvitationToken(token: string): Promise<string> {
  const digest = await globalThis.crypto.subtle.digest(
    'SHA-256',
    utf8ToBytes(token),
  )
  return [...new Uint8Array(digest)]
    .map((byte) => byte.toString(16).padStart(2, '0'))
    .join('')
}

export function invitationExpiryIso(now = Date.now()): string {
  return new Date(now + INVITATION_TTL_DAYS * 24 * 60 * 60 * 1000).toISOString()
}

/** Recovery codes are 8 base32 characters shown once, grouped 4-4. */
export function createRecoveryCode(): string {
  const bytes = new Uint8Array(5)
  globalThis.crypto.getRandomValues(bytes)
  const code = encodeBase32(bytes)
  return `${code.slice(0, 4)}-${code.slice(4)}`
}
