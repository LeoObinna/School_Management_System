import { describe, expect, it } from 'vitest'
import {
  buildOtpAuthUri,
  decodeBase32,
  encodeBase32,
  generateTotp,
  generateTotpSecret,
  hotp,
  timeStep,
  verifyTotp,
} from '../totp'

// RFC 6238 test secret (ASCII "12345678901234567890") in base32.
const RFC_SECRET = 'GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ'

describe('base32', () => {
  it('encodes and decodes bytes symmetrically', () => {
    const bytes = new Uint8Array([0, 1, 2, 250, 251, 252, 253, 254, 255])
    expect(decodeBase32(encodeBase32(bytes))).toEqual(bytes)
  })

  it('decodes the RFC 6238 secret to the documented ASCII bytes', () => {
    const decoded = decodeBase32(RFC_SECRET)
    expect(new TextDecoder().decode(decoded)).toBe('12345678901234567890')
  })

  it('rejects invalid characters', () => {
    expect(() => decodeBase32('ABC1')).toThrow(/Invalid base32/)
  })

  it('generates 160-bit secrets by default', () => {
    const secret = generateTotpSecret()
    expect(decodeBase32(secret)).toHaveLength(20)
    expect(secret).toMatch(/^[A-Z2-7]+$/)
  })
})

describe('HOTP/TOTP (RFC 6238 vectors)', () => {
  const vectors: Array<[number, string]> = [
    [59, '94287082'],
    [1111111109, '07081804'],
    [1111111111, '14050471'],
    [1234567890, '89005924'],
    [2000000000, '69279037'],
    [20000000000, '65353130'],
  ]

  it.each(vectors)('matches the vector at T=%i', async (time, expected) => {
    const counter = Math.floor(time / 30)
    expect(await hotp(RFC_SECRET, counter, 8)).toBe(expected)
  })

  it('derives the 6-digit form used by the portal', async () => {
    expect(await generateTotp(RFC_SECRET, { at: 59_000 })).toBe('287082')
  })

  it('computes the time step from milliseconds', () => {
    expect(timeStep(59_000)).toBe(1)
    expect(timeStep(60_000)).toBe(2)
  })
})

describe('verifyTotp', () => {
  it('accepts the current code and returns the matched step', async () => {
    const at = 1111111109_000
    const code = await generateTotp(RFC_SECRET, { at })
    const result = await verifyTotp(RFC_SECRET, code, { at })
    expect(result.valid).toBe(true)
    expect(result.step).toBe(timeStep(at))
  })

  it('accepts one step of clock drift', async () => {
    const code = await generateTotp(RFC_SECRET, { at: 60_000 })
    const result = await verifyTotp(RFC_SECRET, code, { at: 90_000 })
    expect(result.valid).toBe(true)
  })

  it('rejects codes outside the window', async () => {
    const code = await generateTotp(RFC_SECRET, { at: 0 })
    const result = await verifyTotp(RFC_SECRET, code, { at: 300_000 })
    expect(result.valid).toBe(false)
    expect(result.reason).toBe('mismatch')
  })

  it('rejects replayed steps', async () => {
    const at = 1234567890_000
    const code = await generateTotp(RFC_SECRET, { at })
    const result = await verifyTotp(RFC_SECRET, code, {
      at,
      lastUsedStep: timeStep(at),
    })
    expect(result.valid).toBe(false)
    expect(result.reason).toBe('replay')
  })

  it('rejects malformed input without throwing', async () => {
    const result = await verifyTotp(RFC_SECRET, 'abcdef')
    expect(result).toEqual({ valid: false, reason: 'format' })
  })
})

describe('buildOtpAuthUri', () => {
  it('encodes issuer, account and algorithm parameters', () => {
    const uri = buildOtpAuthUri({
      secret: RFC_SECRET,
      accountName: 'admin@example.com',
      issuer: 'Test School',
    })
    expect(uri.startsWith('otpauth://totp/')).toBe(true)
    expect(uri).toContain('secret=GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ')
    expect(uri).toContain('issuer=Test+School')
    expect(uri).toContain('algorithm=SHA1')
    expect(uri).toContain('digits=6')
    expect(uri).toContain('period=30')
  })
})
