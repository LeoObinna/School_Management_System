/**
 * Tests for the RBAC seed catalog: permission uniqueness/format and the
 * invariant that every role references permissions that actually exist.
 */
import { describe, it, expect } from 'vitest'
import {
  PERMISSION_SLUGS,
  PERMISSIONS,
  ROLES,
  ROLE_PERMISSIONS,
} from '../catalog'

describe('permission catalog', () => {
  it('has unique slugs', () => {
    expect(new Set(PERMISSION_SLUGS).size).toBe(PERMISSION_SLUGS.length)
  })

  it('uses dotted resource.action slugs', () => {
    for (const slug of PERMISSION_SLUGS) {
      expect(slug).toMatch(/^[a-z_]+(\.[a-z_]+)+$/)
    }
  })

  it('derives a group and human name for every permission', () => {
    expect(PERMISSIONS).toHaveLength(PERMISSION_SLUGS.length)
    for (const p of PERMISSIONS) {
      expect(p.group.length).toBeGreaterThan(0)
      expect(p.name.length).toBeGreaterThan(0)
    }
  })
})

describe('role catalog', () => {
  it('defines the documented roles', () => {
    expect(ROLES.map((r) => r.slug)).toEqual([
      'super_admin',
      'admin',
      'owner',
      'accountant',
      'security',
      'teacher',
      'head_of_department',
      'exam_officer',
      'head_of_security',
      'nurse',
      'librarian',
      'transport_officer',
      'receptionist',
      'hr_officer',
      'counsellor',
      'it_officer',
      'student',
      'parent',
    ])
  })

  it('keeps the owner read-only except for approvals', () => {
    const owner = ROLE_PERMISSIONS.owner
    expect(owner).toContain('fees.approve')
    expect(owner).toContain('approvals.decide')
    expect(owner).not.toContain('fees.discounts.manage')
    expect(owner).not.toContain('invoices.instalments.manage')
    expect(owner).not.toContain('staff.leave.manage')
    expect(owner).not.toContain('payroll.manage')
  })

  it('grants approval decisions only to approver roles', () => {
    for (const role of ['owner', 'head_of_department', 'exam_officer'] as const) {
      expect(ROLE_PERMISSIONS[role]).toContain('approvals.decide')
    }
    for (const role of ['teacher', 'accountant', 'security', 'student', 'parent'] as const) {
      expect(ROLE_PERMISSIONS[role]).not.toContain('approvals.decide')
    }
  })

  it('keeps departmental staff inside their module', () => {
    expect(ROLE_PERMISSIONS.nurse).toContain('documents.manage')
    expect(ROLE_PERMISSIONS.nurse).not.toContain('fees.view')
    expect(ROLE_PERMISSIONS.nurse).not.toContain('exam_results.enter')
    expect(ROLE_PERMISSIONS.hr_officer).not.toContain('payments.record')
    expect(ROLE_PERMISSIONS.receptionist).not.toContain('exam_results.enter')
    expect(ROLE_PERMISSIONS.it_officer).not.toContain('fees.view')
  })

  it('keeps payroll preparation with the accountant and approval with the owner', () => {
    expect(ROLE_PERMISSIONS.accountant).toContain('payroll.manage')
    expect(ROLE_PERMISSIONS.accountant).not.toContain('payroll.approve')
    expect(ROLE_PERMISSIONS.owner).toContain('payroll.approve')
    expect(ROLE_PERMISSIONS.admin).not.toContain('budgets.approve')
    expect(ROLE_PERMISSIONS.owner).toContain('budgets.approve')
  })

  it('grants security officers gate & safety permissions only', () => {
    const slugs = ROLE_PERMISSIONS.security
    expect(slugs).toContain('security.gate.manage')
    expect(slugs).toContain('security.pickup.manage')
    expect(slugs).not.toContain('fees.view')
    expect(slugs).not.toContain('exam_results.enter')
  })

  it('keeps accountants out of academic and security modules', () => {
    const slugs = ROLE_PERMISSIONS.accountant
    expect(slugs).toContain('fees.manage_structure')
    expect(slugs).not.toContain('exam_results.enter')
    expect(slugs).not.toContain('security.gate.manage')
  })

  it('keeps fee-structure approval owner-only (requirements §6.5)', () => {
    expect(ROLE_PERMISSIONS.owner).toContain('fees.approve')
    expect(ROLE_PERMISSIONS.admin).not.toContain('fees.approve')
    expect(ROLE_PERMISSIONS.accountant).not.toContain('fees.approve')
  })

  it('keeps large-refund approval with a checker, not the accountant', () => {
    expect(ROLE_PERMISSIONS.accountant).toContain('payments.refund')
    expect(ROLE_PERMISSIONS.accountant).not.toContain('payments.approve')
    expect(ROLE_PERMISSIONS.admin).toContain('payments.approve')
    expect(ROLE_PERMISSIONS.owner).toContain('payments.approve')
  })

  it('only references existing permission slugs', () => {
    const known = new Set<string>(PERMISSION_SLUGS)
    for (const role of ROLES) {
      for (const slug of ROLE_PERMISSIONS[role.slug]) {
        expect(known.has(slug)).toBe(true)
      }
    }
  })

  it('grants super admin every permission', () => {
    expect(ROLE_PERMISSIONS.super_admin).toHaveLength(PERMISSION_SLUGS.length)
  })

  it('never grants teachers or students finance permissions', () => {
    const finance = (slugs: readonly string[]) =>
      slugs.filter(
        (s) =>
          s.startsWith('fees.') ||
          s.startsWith('invoices.') ||
          s.startsWith('payments.') ||
          s.startsWith('receipts.') ||
          s === 'finance.export',
      )
    expect(finance(ROLE_PERMISSIONS.teacher)).toHaveLength(0)
    expect(finance(ROLE_PERMISSIONS.student)).toHaveLength(0)
  })

  it('includes Phase 10 events and gallery permissions', () => {
    expect(PERMISSION_SLUGS).toContain('events.view')
    expect(PERMISSION_SLUGS).toContain('events.manage')
    expect(PERMISSION_SLUGS).toContain('gallery.view')
    expect(PERMISSION_SLUGS).toContain('gallery.manage')
  })

  it('grants events.view and gallery.view to non-admin roles', () => {
    for (const role of ['teacher', 'student', 'parent'] as const) {
      expect(ROLE_PERMISSIONS[role]).toContain('events.view')
      expect(ROLE_PERMISSIONS[role]).toContain('gallery.view')
      expect(ROLE_PERMISSIONS[role]).not.toContain('events.manage')
      expect(ROLE_PERMISSIONS[role]).not.toContain('gallery.manage')
    }
  })
})
