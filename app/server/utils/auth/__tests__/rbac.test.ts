/**
 * Phase 1 gate — negative RBAC matrix.
 *
 * The guards in `rbac.ts` are the only authoritative enforcement point
 * for private endpoints. This suite proves the deny paths: anonymous
 * callers get 401, authenticated callers without the permission get 403,
 * and allowed callers receive the resolved context unchanged.
 *
 * `getAuthContext` is mocked because it reads signed session cookies;
 * every other line executed here is the real production guard logic.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { H3Event } from 'h3'

const mocks = vi.hoisted(() => ({ getAuthContext: vi.fn() }))

vi.mock('../context', () => ({
  getAuthContext: mocks.getAuthContext,
}))

import {
  requireAnyPermission,
  requirePermission,
  requireRole,
  requireUser,
} from '../rbac'
import type { AuthContext } from '../context'

const event = {} as H3Event

function context(overrides: Partial<AuthContext> = {}): AuthContext {
  return {
    user: {
      id: 'user-1',
      name: 'Test User',
      email: 'test@example.com',
      phone: null,
      avatarUrl: null,
      isActive: true,
      mustChangePassword: false,
      mfaEnabled: false,
      mfaRequired: false,
    },
    roles: ['teacher'],
    permissions: ['attendance.mark'],
    sessionId: 'session-1',
    ...overrides,
  }
}

/** Runs a guard and returns the thrown status code, or null when allowed. */
function statusCodeOf(run: () => unknown): number | null {
  try {
    run()
    return null
  } catch (error) {
    return (error as { statusCode?: number }).statusCode ?? -1
  }
}

beforeEach(() => {
  mocks.getAuthContext.mockReset()
  mocks.getAuthContext.mockReturnValue(null)
})

describe('requireUser', () => {
  it('rejects anonymous requests with 401', () => {
    expect(statusCodeOf(() => requireUser(event))).toBe(401)
  })

  it('returns the resolved context when authenticated', () => {
    const auth = context()
    mocks.getAuthContext.mockReturnValue(auth)
    expect(requireUser(event)).toBe(auth)
  })
})

describe('requirePermission', () => {
  it('rejects anonymous requests with 401 before checking the permission', () => {
    expect(statusCodeOf(() => requirePermission(event, 'students.view'))).toBe(401)
  })

  it('rejects an authenticated role that lacks the permission with 403', () => {
    mocks.getAuthContext.mockReturnValue(context())
    expect(statusCodeOf(() => requirePermission(event, 'payments.verify'))).toBe(403)
  })

  it('allows an explicitly granted permission', () => {
    const auth = context({ permissions: ['attendance.mark'] })
    mocks.getAuthContext.mockReturnValue(auth)
    expect(requirePermission(event, 'attendance.mark')).toBe(auth)
  })

  it('does not let role names alone satisfy a permission', () => {
    // A teacher role without the grant must still be denied.
    mocks.getAuthContext.mockReturnValue(
      context({ roles: ['teacher'], permissions: [] }),
    )
    expect(statusCodeOf(() => requirePermission(event, 'attendance.mark'))).toBe(403)
  })

  it('grants super_admin the wildcard without explicit grant rows', () => {
    const auth = context({ roles: ['super_admin'], permissions: [] })
    mocks.getAuthContext.mockReturnValue(auth)
    expect(requirePermission(event, 'payments.refund')).toBe(auth)
  })
})

describe('requireAnyPermission', () => {
  it('rejects anonymous requests with 401', () => {
    expect(
      statusCodeOf(() => requireAnyPermission(event, ['fees.view', 'payments.view'])),
    ).toBe(401)
  })

  it('rejects a caller holding none of the alternatives with 403', () => {
    mocks.getAuthContext.mockReturnValue(context({ permissions: ['attendance.mark'] }))
    expect(
      statusCodeOf(() => requireAnyPermission(event, ['fees.view', 'payments.view'])),
    ).toBe(403)
  })

  it('allows a caller holding any single alternative', () => {
    const auth = context({ permissions: ['payments.view'] })
    mocks.getAuthContext.mockReturnValue(auth)
    expect(requireAnyPermission(event, ['fees.view', 'payments.view'])).toBe(auth)
  })
})

describe('requireRole', () => {
  it('rejects anonymous requests with 401', () => {
    expect(statusCodeOf(() => requireRole(event, 'admin'))).toBe(401)
  })

  it('rejects a caller without any of the required roles with 403', () => {
    mocks.getAuthContext.mockReturnValue(context({ roles: ['teacher'] }))
    expect(statusCodeOf(() => requireRole(event, 'admin', 'owner'))).toBe(403)
  })

  it('allows a caller holding one of the required roles', () => {
    const auth = context({ roles: ['teacher', 'admin'] })
    mocks.getAuthContext.mockReturnValue(auth)
    expect(requireRole(event, 'admin', 'owner')).toBe(auth)
  })
})
