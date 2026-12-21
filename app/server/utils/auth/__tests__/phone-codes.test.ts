import { describe, expect, it } from 'vitest'
import {
  PHONE_CODE_MAX_ATTEMPTS,
  codeIsUsable,
  evaluateCodeRequest,
  generatePhoneCode,
  hashPhoneCode,
  isWellFormedCode,
} from '../phone-codes'

describe('generatePhoneCode', () => {
  it('makes six-digit codes', () => {
    for (let i = 0; i < 50; i += 1) {
      expect(generatePhoneCode()).toMatch(/^\d{6}$/)
    }
  })
})

describe('hashPhoneCode', () => {
  it('binds the hash to secret, phone and code', async () => {
    const base = await hashPhoneCode('s', '+2348031234567', '123456')
    expect(base).toMatch(/^[0-9a-f]{64}$/)
    expect(await hashPhoneCode('s', '+2348031234567', '123456')).toBe(base)
    expect(await hashPhoneCode('s', '+2348031234568', '123456')).not.toBe(base)
    expect(await hashPhoneCode('t', '+2348031234567', '123456')).not.toBe(base)
    expect(await hashPhoneCode('s', '+2348031234567', '123457')).not.toBe(base)
  })
})

describe('evaluateCodeRequest', () => {
  const now = 10_000_000

  it('allows the first code', () => {
    expect(evaluateCodeRequest([], now).allowed).toBe(true)
  })

  it('makes the parent wait a minute between codes', () => {
    const result = evaluateCodeRequest([now - 20_000], now)
    expect(result).toEqual({ allowed: false, retryAfterSeconds: 40 })
  })

  it('allows at most three codes an hour', () => {
    const sent = [now - 50 * 60_000, now - 30 * 60_000, now - 5 * 60_000]
    const result = evaluateCodeRequest(sent, now)
    expect(result.allowed).toBe(false)
    expect(result.retryAfterSeconds).toBe(10 * 60)
  })

  it('ignores codes older than an hour', () => {
    const sent = [now - 120 * 60_000, now - 90 * 60_000, now - 61 * 60_000]
    expect(evaluateCodeRequest(sent, now).allowed).toBe(true)
  })
})

describe('codeIsUsable', () => {
  const now = Date.parse('2026-12-21T10:00:00Z')
  const fresh = { attempts: 0, expiresAt: '2026-12-21T10:05:00Z', consumedAt: null }

  it('accepts a fresh code', () => {
    expect(codeIsUsable(fresh, now)).toBe(true)
  })

  it('rejects used, expired or over-guessed codes', () => {
    expect(codeIsUsable({ ...fresh, consumedAt: '2026-12-21T09:59:00Z' }, now)).toBe(false)
    expect(codeIsUsable({ ...fresh, expiresAt: '2026-12-21T09:59:00Z' }, now)).toBe(false)
    expect(codeIsUsable({ ...fresh, attempts: PHONE_CODE_MAX_ATTEMPTS }, now)).toBe(false)
  })
})

describe('isWellFormedCode', () => {
  it('needs exactly six digits', () => {
    expect(isWellFormedCode('012345')).toBe(true)
    expect(isWellFormedCode('12345')).toBe(false)
    expect(isWellFormedCode('12a456')).toBe(false)
  })
})
