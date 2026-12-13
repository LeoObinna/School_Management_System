import { describe, expect, it } from 'vitest'
import {
  INVITATION_TTL_DAYS,
  createInvitationToken,
  createRecoveryCode,
  hashInvitationToken,
  invitationExpiryIso,
} from '../invitations'

describe('invitation tokens', () => {
  it('creates unique, URL-safe tokens', () => {
    const first = createInvitationToken()
    const second = createInvitationToken()
    expect(first).not.toBe(second)
    expect(first).toMatch(/^[A-Za-z0-9_-]+$/)
    expect(first.length).toBeGreaterThan(30)
  })

  it('hashes deterministically to 64 hex characters', async () => {
    const token = createInvitationToken()
    const first = await hashInvitationToken(token)
    const second = await hashInvitationToken(token)
    expect(first).toBe(second)
    expect(first).toMatch(/^[0-9a-f]{64}$/)
    expect(first).not.toContain(token)
  })

  it('changes the hash when the token changes', async () => {
    expect(await hashInvitationToken('a')).not.toBe(
      await hashInvitationToken('b'),
    )
  })

  it('expires seven days after creation', () => {
    const now = Date.UTC(2026, 0, 1)
    const expiry = new Date(invitationExpiryIso(now)).getTime()
    expect(expiry - now).toBe(INVITATION_TTL_DAYS * 24 * 60 * 60 * 1000)
  })
})

describe('recovery codes', () => {
  it('creates readable 4-4 codes', () => {
    const code = createRecoveryCode()
    expect(code).toMatch(/^[A-Z2-7]{4}-[A-Z2-7]{4}$/)
  })

  it('does not repeat across a batch', () => {
    const codes = new Set(Array.from({ length: 20 }, createRecoveryCode))
    expect(codes.size).toBe(20)
  })
})
