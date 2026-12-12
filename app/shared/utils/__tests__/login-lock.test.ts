import { describe, expect, it } from 'vitest'
import {
  ACCOUNT_LOCK_MINUTES,
  MAX_FAILED_LOGIN_ATTEMPTS,
  CLEARED_LOGIN_FAILURES,
  evaluateAccountLock,
  nextFailureState,
} from '../login-lock'

const NOW = Date.parse('2026-12-12T08:00:00.000Z')

describe('evaluateAccountLock', () => {
  it('is unlocked with no lock timestamp', () => {
    expect(
      evaluateAccountLock({ failedLoginAttempts: 3, lockedUntil: null }, NOW),
    ).toEqual({ locked: false, retryAfterSeconds: 0 })
  })

  it('is locked while the timestamp is in the future', () => {
    const until = new Date(NOW + 5 * 60_000).toISOString()
    const result = evaluateAccountLock(
      { failedLoginAttempts: 5, lockedUntil: until },
      NOW,
    )
    expect(result.locked).toBe(true)
    expect(result.retryAfterSeconds).toBe(300)
  })

  it('treats an expired lock as unlocked', () => {
    const until = new Date(NOW - 1_000).toISOString()
    expect(
      evaluateAccountLock({ failedLoginAttempts: 5, lockedUntil: until }, NOW),
    ).toEqual({ locked: false, retryAfterSeconds: 0 })
  })
})

describe('nextFailureState', () => {
  it('increments the counter below the threshold without locking', () => {
    const outcome = nextFailureState(
      { failedLoginAttempts: 0, lockedUntil: null },
      NOW,
    )
    expect(outcome.failedLoginAttempts).toBe(1)
    expect(outcome.justLocked).toBe(false)
    expect(outcome.lockedUntil).toBeNull()
    expect(outcome.attemptsRemaining).toBe(MAX_FAILED_LOGIN_ATTEMPTS - 1)
  })

  it('locks on the threshold attempt', () => {
    const outcome = nextFailureState(
      { failedLoginAttempts: MAX_FAILED_LOGIN_ATTEMPTS - 1, lockedUntil: null },
      NOW,
    )
    expect(outcome.justLocked).toBe(true)
    expect(outcome.failedLoginAttempts).toBe(MAX_FAILED_LOGIN_ATTEMPTS)
    expect(outcome.attemptsRemaining).toBe(0)
    expect(outcome.lockedUntil).toBe(
      new Date(NOW + ACCOUNT_LOCK_MINUTES * 60_000).toISOString(),
    )
  })

  it('restarts the counter after an expired lock', () => {
    const outcome = nextFailureState(
      {
        failedLoginAttempts: MAX_FAILED_LOGIN_ATTEMPTS,
        lockedUntil: new Date(NOW - 60_000).toISOString(),
      },
      NOW,
    )
    expect(outcome.failedLoginAttempts).toBe(1)
    expect(outcome.justLocked).toBe(false)
  })

  it('exposes a cleared state for successful logins', () => {
    expect(CLEARED_LOGIN_FAILURES).toEqual({
      failedLoginAttempts: 0,
      lockedUntil: null,
    })
  })
})
