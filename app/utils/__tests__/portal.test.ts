/**
 * Phase 16A login-redirect routing: student/parent/teacher roles land
 * on their portal home; staff/admin keep the staff dashboard. Pure
 * functions — mirrors the owner decision recorded in the Phase 16 plan.
 * Phase 18A: the staff dashboard moved from `/` to `/dashboard` (the
 * public website owns `/`).
 */
import { describe, expect, it } from 'vitest'
import {
  landingPathForRole,
  landingPathForRoles,
  ROLE_LANDING,
  ROLE_PRIORITY,
  primaryPortalRole,
  portalSwitchLinks,
  PORTAL_NAV,
} from '../portal'
import type { RoleSlug } from '~/shared/types'

function roles(...slugs: RoleSlug[]): RoleSlug[] {
  return slugs
}

describe('primaryPortalRole', () => {
  it('returns null for staff and admin roles', () => {
    expect(primaryPortalRole(roles('super_admin'))).toBeNull()
    expect(primaryPortalRole(roles('admin'))).toBeNull()
  })

  it('still returns null when a staff role is combined with a portal role', () => {
    // An admin who also has a teacher profile keeps the staff dashboard.
    expect(primaryPortalRole(roles('admin', 'teacher'))).toBeNull()
    expect(primaryPortalRole(roles('super_admin', 'student'))).toBeNull()
  })

  it('maps each portal role to itself', () => {
    expect(primaryPortalRole(roles('teacher'))).toBe('teacher')
    expect(primaryPortalRole(roles('parent'))).toBe('parent')
    expect(primaryPortalRole(roles('student'))).toBe('student')
  })

  it('prefers teacher over parent and student when several resolve', () => {
    expect(primaryPortalRole(roles('parent', 'teacher'))).toBe('teacher')
    expect(
      primaryPortalRole(roles('student', 'parent', 'teacher')),
    ).toBe('teacher')
  })

  it('prefers parent over student', () => {
    expect(primaryPortalRole(roles('student', 'parent'))).toBe('parent')
  })

  it('returns null for unknown or empty role lists', () => {
    expect(primaryPortalRole([])).toBeNull()
  })

  it('treats every specialist role as staff, even alongside teacher', () => {
    expect(primaryPortalRole(roles('security'))).toBeNull()
    expect(primaryPortalRole(roles('accountant', 'teacher'))).toBeNull()
    expect(primaryPortalRole(roles('nurse', 'parent'))).toBeNull()
    expect(primaryPortalRole(roles('hr_officer'))).toBeNull()
  })
})

describe('landingPathForRoles', () => {
  it('sends portal roles to their /portal/* home', () => {
    expect(landingPathForRoles(roles('student'))).toBe('/portal/student')
    expect(landingPathForRoles(roles('parent'))).toBe('/portal/parent')
    expect(landingPathForRoles(roles('teacher'))).toBe('/portal/teacher')
  })

  it('sends staff and unknown users to the staff dashboard', () => {
    expect(landingPathForRoles(roles('super_admin'))).toBe('/dashboard')
    expect(landingPathForRoles(roles('admin'))).toBe('/dashboard')
    expect(landingPathForRoles([])).toBe('/dashboard')
  })

  it('routes every specialist role to the surface it owns', () => {
    expect(landingPathForRoles(roles('owner'))).toBe('/reports/owner')
    expect(landingPathForRoles(roles('accountant'))).toBe('/finance/invoices')
    expect(landingPathForRoles(roles('security'))).toBe('/users')
    expect(landingPathForRoles(roles('head_of_security'))).toBe('/security')
    expect(landingPathForRoles(roles('hr_officer'))).toBe('/staff/contracts')
    expect(landingPathForRoles(roles('receptionist'))).toBe('/admissions')
    expect(landingPathForRoles(roles('exam_officer'))).toBe('/exams')
    expect(landingPathForRoles(roles('head_of_department'))).toBe('/approvals')
    expect(landingPathForRoles(roles('it_officer'))).toBe('/settings')
    expect(landingPathForRoles(roles('counsellor'))).toBe('/students')
    expect(landingPathForRoles(roles('librarian'))).toBe('/resources')
    expect(landingPathForRoles(roles('nurse'))).toBe('/dashboard')
    expect(landingPathForRoles(roles('transport_officer'))).toBe('/dashboard')
  })

  it('prefers staff ownership over portal access for multi-role accounts', () => {
    expect(landingPathForRoles(roles('teacher', 'parent'))).toBe(
      '/portal/teacher',
    )
    expect(landingPathForRoles(roles('security', 'teacher'))).toBe('/users')
    expect(landingPathForRoles(roles('owner', 'parent'))).toBe('/reports/owner')
  })

  it('defines a landing page and priority entry for all 18 roles', () => {
    const allRoles: RoleSlug[] = [
      'super_admin',
      'admin',
      'owner',
      'accountant',
      'security',
      'head_of_security',
      'teacher',
      'head_of_department',
      'exam_officer',
      'nurse',
      'librarian',
      'transport_officer',
      'receptionist',
      'hr_officer',
      'counsellor',
      'it_officer',
      'student',
      'parent',
    ]
    expect(ROLE_PRIORITY).toHaveLength(allRoles.length)
    for (const role of allRoles) {
      expect(ROLE_LANDING[role]).toBeTruthy()
      expect(landingPathForRole(role)).toBe(ROLE_LANDING[role])
    }
  })
})

describe('portalSwitchLinks', () => {
  it('lets a staff member who is a parent move between views', () => {
    expect(portalSwitchLinks(roles('accountant', 'parent'), 'staff')).toEqual([
      { to: '/portal/parent', label: 'Switch to parent view' },
    ])
    expect(portalSwitchLinks(roles('accountant', 'parent'), 'parent')).toEqual([
      { to: '/finance/invoices', label: 'Switch to staff view' },
    ])
  })

  it('links a teacher who is a parent to both portals', () => {
    expect(portalSwitchLinks(roles('teacher', 'parent'), 'teacher')).toEqual([
      { to: '/portal/parent', label: 'Switch to parent view' },
    ])
  })

  it('offers nothing to a single-role account', () => {
    expect(portalSwitchLinks(roles('parent'), 'parent')).toEqual([])
    expect(portalSwitchLinks(roles('student'), 'student')).toEqual([])
  })
})

describe('PORTAL_NAV', () => {
  it('keeps the parent tab row short enough to fit', () => {
    expect(PORTAL_NAV.parent.filter((item) => !item.more).length).toBeLessThanOrEqual(6)
  })
})
