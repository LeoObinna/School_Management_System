import { describe, expect, it } from 'vitest'
import { sanitizeAuditPayload } from '../audit'

describe('sanitizeAuditPayload', () => {
  it('redacts sensitive keys at any depth', () => {
    const result = sanitizeAuditPayload({
      email: 'person@example.com',
      password: 'hunter2',
      nested: {
        tokenHash: 'abc',
        userAgent: 'browser',
        list: [{ apiKey: 'k', ok: true }],
      },
    })
    expect(result).toContain('person@example.com')
    expect(result).not.toContain('hunter2')
    expect(result).not.toContain('abc')
    expect(result).not.toContain('"k"')
    expect(result).toContain('[redacted]')
    expect(result).toContain('browser')
  })

  it('returns null for missing payloads', () => {
    expect(sanitizeAuditPayload(undefined)).toBeNull()
    expect(sanitizeAuditPayload(null)).toBeNull()
  })

  it('truncates very deep structures instead of throwing', () => {
    let nested: Record<string, unknown> = { value: 1 }
    for (let i = 0; i < 12; i += 1) nested = { nested }
    const result = sanitizeAuditPayload(nested)
    expect(result).toContain('[truncated]')
  })

  it('caps long arrays', () => {
    const result = sanitizeAuditPayload(
      Array.from({ length: 150 }, (_, index) => index),
    )
    expect(JSON.parse(result!)).toHaveLength(100)
  })
})
