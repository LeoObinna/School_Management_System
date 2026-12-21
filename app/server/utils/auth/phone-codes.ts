/**
 * Pure rules for one-time phone sign-in codes.
 *
 * Each SMS costs money, so requests are capped per number: one code a
 * minute and three an hour. A code lives ten minutes, is single-use,
 * and is void after five wrong guesses. Only an HMAC (keyed with the
 * server secret and bound to the phone number) is stored, so a leaked
 * table cannot be brute-forced offline.
 */
import { utf8ToBytes } from './encoding'

function bytesToHex(bytes: Uint8Array): string {
  return [...bytes].map((byte) => byte.toString(16).padStart(2, '0')).join('')
}

export const PHONE_CODE_TTL_SECONDS = 10 * 60
export const PHONE_CODE_MAX_ATTEMPTS = 5
export const PHONE_CODE_RESEND_GAP_SECONDS = 60
export const PHONE_CODE_MAX_PER_HOUR = 3
export const PHONE_CODE_LENGTH = 6

/** Uniform random six-digit code (no modulo bias). */
export function generatePhoneCode(): string {
  const limit = 4_294_967_296 - (4_294_967_296 % 1_000_000)
  const buffer = new Uint32Array(1)
  for (;;) {
    globalThis.crypto.getRandomValues(buffer)
    const value = buffer[0]!
    if (value < limit) {
      return String(value % 1_000_000).padStart(PHONE_CODE_LENGTH, '0')
    }
  }
}

export async function hashPhoneCode(
  secret: string,
  phone: string,
  code: string,
): Promise<string> {
  const key = await globalThis.crypto.subtle.importKey(
    'raw',
    utf8ToBytes(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign'],
  )
  const signature = await globalThis.crypto.subtle.sign(
    'HMAC',
    key,
    utf8ToBytes(`phone-code:${phone}:${code}`),
  )
  return bytesToHex(new Uint8Array(signature))
}

/** Whether another code may be sent, given when earlier ones were sent. */
export function evaluateCodeRequest(
  recentCreatedAtMs: readonly number[],
  nowMs: number,
): { allowed: boolean; retryAfterSeconds: number } {
  const hourAgo = nowMs - 3600_000
  const lastHour = recentCreatedAtMs.filter((ts) => ts > hourAgo).sort((a, b) => a - b)
  const latest = lastHour[lastHour.length - 1]
  if (latest !== undefined) {
    const gapEnds = latest + PHONE_CODE_RESEND_GAP_SECONDS * 1000
    if (gapEnds > nowMs) {
      return { allowed: false, retryAfterSeconds: Math.ceil((gapEnds - nowMs) / 1000) }
    }
  }
  if (lastHour.length >= PHONE_CODE_MAX_PER_HOUR) {
    const frees = lastHour[0]! + 3600_000
    return { allowed: false, retryAfterSeconds: Math.max(1, Math.ceil((frees - nowMs) / 1000)) }
  }
  return { allowed: true, retryAfterSeconds: 0 }
}

/** Whether a stored code can still be tried. */
export function codeIsUsable(
  record: { attempts: number; expiresAt: string; consumedAt: string | null },
  nowMs: number,
): boolean {
  return (
    !record.consumedAt &&
    record.attempts < PHONE_CODE_MAX_ATTEMPTS &&
    new Date(record.expiresAt).getTime() > nowMs
  )
}

export function isWellFormedCode(code: string): boolean {
  return new RegExp(`^\\d{${PHONE_CODE_LENGTH}}$`).test(code)
}
