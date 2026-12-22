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

  it('grants the owner full system access', () => {
    expect(ROLE_PERMISSIONS.owner).toEqual([...PERMISSION_SLUGS])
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

  it('keeps payroll visibility read-only for the accountant and manageable by the owner', () => {
    expect(ROLE_PERMISSIONS.accountant).toContain('payroll.view')
    expect(ROLE_PERMISSIONS.accountant).not.toContain('payroll.manage')
    expect(ROLE_PERMISSIONS.accountant).not.toContain('payroll.approve')
    expect(ROLE_PERMISSIONS.owner).toContain('payroll.manage')
    expect(ROLE_PERMISSIONS.owner).toContain('payroll.approve')
    expect(ROLE_PERMISSIONS.admin).not.toContain('budgets.approve')
    expect(ROLE_PERMISSIONS.owner).toContain('budgets.approve')
  })

  it('limits security officers to audit and identity/access management', () => {
    expect(ROLE_PERMISSIONS.security).toEqual([
      'dashboard.view',
      'users.view',
      'users.create',
      'users.update',
      'users.delete',
      'users.invite',
      'roles.view',
      'roles.manage',
      'audit_logs.view',
      'mfa.manage',
    ])
    expect(ROLE_PERMISSIONS.head_of_security).toContain('security.gate.manage')
    expect(ROLE_PERMISSIONS.head_of_security).not.toContain('users.create')
  })

  it('lets the bursar / accountant bill and record payments but not refund', () => {
    expect(ROLE_PERMISSIONS.accountant).not.toContain('payments.refund')
    expect(ROLE_PERMISSIONS.accountant).not.toContain('payments.approve')
    expect(ROLE_PERMISSIONS.accountant).not.toContain('fees.approve')
    expect(ROLE_PERMISSIONS.accountant).not.toContain('fees.manage_structure')
    expect(ROLE_PERMISSIONS.accountant).toEqual([
      'dashboard.view',
      'students.view',
      'fees.view',
      'invoices.view',
      'invoices.create',
      'invoices.update',
      'payments.view',
      'payments.record',
      'payments.verify',
      'receipts.view',
      'receipts.generate',
      'finance.export',
      'expenses.view',
      'budgets.view',
      'payroll.view',
      'reconciliation.view',
      'families.view',
      'fees.selections.manage',
    ])
  })

  it('keeps pupil health and staff HR records with the roles that need them', () => {
    for (const role of ['accountant', 'teacher', 'security', 'receptionist'] as const) {
      expect(ROLE_PERMISSIONS[role]).not.toContain('students.health.view')
      expect(ROLE_PERMISSIONS[role]).not.toContain('staff.hr_records.view')
    }
    expect(ROLE_PERMISSIONS.nurse).toContain('students.health.manage')
    expect(ROLE_PERMISSIONS.counsellor).toContain('students.health.view')
    expect(ROLE_PERMISSIONS.counsellor).not.toContain('students.health.manage')
    expect(ROLE_PERMISSIONS.hr_officer).toContain('staff.hr_records.manage')
    expect(ROLE_PERMISSIONS.admin).toContain('families.manage')
  })

  it('keeps fee-structure approval owner-only (requirements §6.5)', () => {
    expect(ROLE_PERMISSIONS.owner).toContain('fees.approve')
    expect(ROLE_PERMISSIONS.admin).not.toContain('fees.approve')
    expect(ROLE_PERMISSIONS.accountant).not.toContain('fees.approve')
  })

  it('keeps refunds and refund approval away from the bursar / accountant', () => {
    // The merged role records cash and transfers (school decision,
    // Phase 3) but money going back out stays with the owner.
    expect(ROLE_PERMISSIONS.accountant).toContain('payments.record')
    for (const slug of ['payments.refund', 'payments.approve'] as const) {
      expect(ROLE_PERMISSIONS.accountant).not.toContain(slug)
    }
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
