/**
 * RFC 6238 TOTP primitives (SHA-1, 6 digits, 30-second step).
 *
 * Pure and dependency-free so it runs identically in Workers, Node and
 * tests. Secrets are base32 (RFC 4648, no padding), matching the format
 * authenticator apps expect. Verification accepts a ±1 step window and
 * rejects replay by returning the matched time step for persistence.
 */

const BASE32_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'

export const TOTP_DEFAULTS = {
  digits: 6,
  stepSeconds: 30,
  window: 1,
} as const

export function encodeBase32(bytes: Uint8Array): string {
  let bits = 0
  let value = 0
  let output = ''
  for (const byte of bytes) {
    value = (value << 8) | byte
    bits += 8
    while (bits >= 5) {
      output += BASE32_ALPHABET[(value >>> (bits - 5)) & 31]
      bits -= 5
    }
  }
  if (bits > 0) {
    output += BASE32_ALPHABET[(value << (5 - bits)) & 31]
  }
  return output
}

export function decodeBase32(input: string): Uint8Array<ArrayBuffer> {
  const normalized = input.toUpperCase().replace(/=+$/g, '').replace(/\s+/g, '')
  if (!normalized) {
    throw new Error('Empty base32 value.')
  }
  let bits = 0
  let value = 0
  const output: number[] = []
  for (const char of normalized) {
    const index = BASE32_ALPHABET.indexOf(char)
    if (index === -1) {
      throw new Error('Invalid base32 character.')
    }
    value = (value << 5) | index
    bits += 5
    if (bits >= 8) {
      output.push((value >>> (bits - 8)) & 0xff)
      bits -= 8
    }
  }
  return new Uint8Array(output)
}

/** Generates a 160-bit base32 secret (the RFC 4226 recommendation). */
export function generateTotpSecret(byteLength = 20): string {
  const bytes = new Uint8Array(byteLength)
  globalThis.crypto.getRandomValues(bytes)
  return encodeBase32(bytes)
}

function counterToBytes(counter: number): Uint8Array<ArrayBuffer> {
  const buffer = new ArrayBuffer(8)
  const view = new DataView(buffer)
  // TOTP counters stay far below 2^53, so split into two 32-bit halves.
  view.setUint32(0, Math.floor(counter / 0x100000000), false)
  view.setUint32(4, counter >>> 0, false)
  return new Uint8Array(buffer)
}

/** Computes an HOTP value for an explicit counter. */
export async function hotp(
  secret: string | Uint8Array<ArrayBuffer>,
  counter: number,
  digits: number = TOTP_DEFAULTS.digits,
): Promise<string> {
  const keyBytes: Uint8Array<ArrayBuffer> =
    typeof secret === 'string' ? decodeBase32(secret) : secret
  const key = await globalThis.crypto.subtle.importKey(
    'raw',
    keyBytes,
    { name: 'HMAC', hash: 'SHA-1' },
    false,
    ['sign'],
  )
  const signature = new Uint8Array(
    await globalThis.crypto.subtle.sign('HMAC', key, counterToBytes(counter)),
  )
  const offset = signature[signature.length - 1]! & 0x0f
  const binary =
    ((signature[offset]! & 0x7f) << 24) |
    ((signature[offset + 1]! & 0xff) << 16) |
    ((signature[offset + 2]! & 0xff) << 8) |
    (signature[offset + 3]! & 0xff)
  return String(binary % 10 ** digits).padStart(digits, '0')
}

export function timeStep(
  atMs: number = Date.now(),
  stepSeconds: number = TOTP_DEFAULTS.stepSeconds,
): number {
  return Math.floor(atMs / 1000 / stepSeconds)
}

/** Computes the current TOTP value. */
export async function generateTotp(
  secret: string,
  options: { at?: number; stepSeconds?: number; digits?: number } = {},
): Promise<string> {
  return hotp(
    secret,
    timeStep(options.at, options.stepSeconds),
    options.digits ?? TOTP_DEFAULTS.digits,
  )
}

export interface TotpVerification {
  valid: boolean
  /** Time step that matched, for replay protection. */
  step?: number
  reason?: 'format' | 'mismatch' | 'replay'
}

/**
 * Verifies a submitted code within the allowed step window.
 * `lastUsedStep` rejects reuse of an already-consumed counter.
 */
export async function verifyTotp(
  secret: string,
  code: string,
  options: {
    at?: number
    stepSeconds?: number
    digits?: number
    window?: number
    lastUsedStep?: number | null
  } = {},
): Promise<TotpVerification> {
  const digits = options.digits ?? TOTP_DEFAULTS.digits
  const normalized = code.replace(/\s+/g, '')
  if (!new RegExp(`^\\d{${digits}}$`).test(normalized)) {
    return { valid: false, reason: 'format' }
  }
  const stepSeconds = options.stepSeconds ?? TOTP_DEFAULTS.stepSeconds
  const window = options.window ?? TOTP_DEFAULTS.window
  const currentStep = timeStep(options.at, stepSeconds)

  for (let offset = -window; offset <= window; offset += 1) {
    const step = currentStep + offset
    if (options.lastUsedStep != null && step <= options.lastUsedStep) {
      continue
    }
    const expected = await hotp(secret, step, digits)
    if (expected === normalized) {
      return { valid: true, step }
    }
  }

  const replayCandidate = await hotp(
    secret,
    options.lastUsedStep ?? currentStep,
    digits,
  )
  return {
    valid: false,
    reason: replayCandidate === normalized ? 'replay' : 'mismatch',
  }
}

/** Builds the otpauth:// URI encoded in the enrollment QR code. */
export function buildOtpAuthUri(input: {
  secret: string
  accountName: string
  issuer: string
  digits?: number
  stepSeconds?: number
}): string {
  const label = encodeURIComponent(`${input.issuer}:${input.accountName}`)
  const params = new URLSearchParams({
    secret: input.secret,
    issuer: input.issuer,
    algorithm: 'SHA1',
    digits: String(input.digits ?? TOTP_DEFAULTS.digits),
    period: String(input.stepSeconds ?? TOTP_DEFAULTS.stepSeconds),
  })
  return `otpauth://totp/${label}?${params.toString()}`
}
