/**
 * Account lockout policy (requirements §8 / §15).
 *
 * Pure functions so the credential boundary is unit-testable without a
 * database or HTTP event. The login route reads the user's counters,
 * calls {@link evaluateAccountLock} before verifying the password, and
 * writes {@link nextFailureState} on a bad credential.
 *
 * The lock is time-based: once `lockedUntil` passes the account is
 * usable again and the attempt counter restarts, so a locked-out parent
 * never needs an administrator to wait — but an administrator can lift
 * it early through the unlock endpoint.
 */

/** Consecutive failures before the account is locked. */
export const MAX_FAILED_LOGIN_ATTEMPTS = 5

/** How long an account stays locked after the threshold is reached. */
export const ACCOUNT_LOCK_MINUTES = 15

export interface LoginLockState {
  failedLoginAttempts: number
  lockedUntil: string | null
}

export interface AccountLockEvaluation {
  locked: boolean
  /** Whole seconds until the lock lifts; 0 when not locked. */
  retryAfterSeconds: number
}

function parseMs(value: string | null | undefined): number | null {
  if (!value) return null
  const ms = new Date(value).getTime()
  return Number.isFinite(ms) ? ms : null
}

/**
 * True when the account is currently locked. An expired lock is not
 * locked — the caller should treat the counter as reset.
 */
export function evaluateAccountLock(
  state: LoginLockState,
  nowMs: number = Date.now(),
): AccountLockEvaluation {
  const until = parseMs(state.lockedUntil)
  if (until === null || until <= nowMs) {
    return { locked: false, retryAfterSeconds: 0 }
  }
  return {
    locked: true,
    retryAfterSeconds: Math.max(1, Math.ceil((until - nowMs) / 1000)),
  }
}

export interface LoginFailureOutcome {
  failedLoginAttempts: number
  lockedUntil: string | null
  /** True on the failure that crosses the threshold. */
  justLocked: boolean
  /** Attempts remaining before a lock (never negative). */
  attemptsRemaining: number
}

/**
 * Computes the new counter/lock after a failed credential check. A lock
 * that has already expired restarts the counter at one so an old lockout
 * cannot lock the account again on the very next typo.
 */
export function nextFailureState(
  state: LoginLockState,
  nowMs: number = Date.now(),
): LoginFailureOutcome {
  const active = evaluateAccountLock(state, nowMs).locked
  // Restart only when a previous lock has actually expired; a null
  // `lockedUntil` with prior failures must keep accumulating.
  const expiredLock = !active && state.lockedUntil !== null
  const previous =
    active || !expiredLock ? state.failedLoginAttempts : 0
  const attempts = previous + 1
  const justLocked = attempts >= MAX_FAILED_LOGIN_ATTEMPTS
  const lockedUntil = justLocked
    ? new Date(nowMs + ACCOUNT_LOCK_MINUTES * 60_000).toISOString()
    : null
  return {
    failedLoginAttempts: attempts,
    lockedUntil,
    justLocked,
    attemptsRemaining: Math.max(0, MAX_FAILED_LOGIN_ATTEMPTS - attempts),
  }
}

export const CLEARED_LOGIN_FAILURES = {
  failedLoginAttempts: 0,
  lockedUntil: null,
} as const
