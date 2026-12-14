/**
 * Phase 9 gate — final role/workflow acceptance matrix.
 *
 * One table drives the whole check: for every seeded role, the matrix
 * says whether the role may perform a capability, and the test asserts
 * the seeded permission list agrees exactly. Workflow machines that the
 * final acceptance pass exercises (documents, CMS, imports, backups) are
 * checked alongside it.
 */
import { describe, expect, it } from 'vitest'
import {
  PERMISSION_SLUGS,
  ROLES,
  ROLE_PERMISSIONS,
  type PermissionSlug,
} from '../../../database/seeds/catalog'
import {
  backupRunStatusEnum,
  backupTriggerEnum,
  importJobStatusEnum,
  importRowStatusEnum,
} from '../../../database/schema/enums'
import {
  BACKUP_RUN_STATUS_VALUES,
  BACKUP_TRIGGER_VALUES,
} from '../../../shared/schemas/backups'
import {
  IMPORT_JOB_STATUS_VALUES,
  IMPORT_ROW_STATUS_VALUES,
} from '../../../shared/schemas/imports'
import { canTransition } from '../cms-policy'
import {
  isConsentActive,
  requiresWatermark,
  scanAllowsDownload,
} from '../../../shared/utils/document-security-policy'

type RoleSlug = (typeof ROLES)[number]['slug']

interface Capability {
  permission: PermissionSlug
  allowed: RoleSlug[]
}

/**
 * The pilot acceptance matrix: who may do what, by role. Every role not
 * listed for a capability must be denied.
 */
const MATRIX: Capability[] = [
  {
    permission: 'imports.manage',
    allowed: ['super_admin', 'admin'],
  },
  {
    permission: 'backup.manage',
    allowed: ['super_admin', 'admin'],
  },
  {
    permission: 'reports.view',
    allowed: [
      'super_admin',
      'admin',
      'owner',
      'accountant',
      'teacher',
      'head_of_department',
      'hr_officer',
      'counsellor',
    ],
  },
  {
    permission: 'reports.export',
    allowed: ['super_admin', 'admin', 'owner', 'accountant'],
  },
  {
    permission: 'audit_logs.view',
    allowed: ['super_admin', 'it_officer'],
  },
  {
    permission: 'fees.approve',
    allowed: ['super_admin', 'owner'],
  },
  {
    permission: 'payments.approve',
    allowed: ['super_admin', 'admin', 'owner'],
  },
  {
    permission: 'payroll.manage',
    allowed: ['super_admin', 'admin', 'accountant'],
  },
  {
    permission: 'payroll.approve',
    allowed: ['super_admin', 'admin', 'owner'],
  },
  {
    permission: 'documents.approve',
    allowed: ['super_admin', 'admin', 'owner', 'exam_officer'],
  },
  {
    permission: 'documents.retention.manage',
    allowed: ['super_admin', 'admin', 'owner'],
  },
  {
    permission: 'cms.publish',
    allowed: ['super_admin', 'admin'],
  },
  {
    permission: 'students.create',
    allowed: ['super_admin', 'admin'],
  },
  {
    permission: 'exam_results.enter',
    allowed: [
      'super_admin',
      'admin',
      'teacher',
      'head_of_department',
      'exam_officer',
    ],
  },
  {
    permission: 'security.gate.manage',
    allowed: ['super_admin', 'admin', 'security', 'head_of_security'],
  },
  {
    permission: 'consent.manage',
    allowed: ['super_admin', 'admin', 'nurse'],
  },
  {
    permission: 'enrollments.view',
    allowed: ['super_admin', 'admin', 'owner', 'teacher', 'head_of_department'],
  },
]

describe('role acceptance matrix', () => {
  it('defines every capability in the permission catalog', () => {
    const catalog = new Set<string>(PERMISSION_SLUGS)
    for (const entry of MATRIX) {
      expect(catalog.has(entry.permission)).toBe(true)
    }
  })

  for (const entry of MATRIX) {
    it(`matches the seeded grant for ${entry.permission}`, () => {
      for (const role of ROLES) {
        const granted = ROLE_PERMISSIONS[role.slug].includes(entry.permission)
        const expected = entry.allowed.includes(role.slug)
        expect(
          granted,
          `${role.slug} → ${entry.permission} (expected ${expected ? 'granted' : 'denied'})`,
        ).toBe(expected)
      }
    })
  }

  it('keeps super admin above every other role', () => {
    for (const role of ROLES) {
      if (role.slug === 'super_admin') continue
      for (const slug of ROLE_PERMISSIONS[role.slug]) {
        expect(PERMISSION_SLUGS).toContain(slug)
      }
    }
    expect(ROLE_PERMISSIONS.super_admin).toHaveLength(PERMISSION_SLUGS.length)
  })
})

describe('workflow acceptance', () => {
  it('publishes CMS content only from allowed states', () => {
    expect(canTransition('draft', 'published')).toBe(true)
    expect(canTransition('scheduled', 'published')).toBe(true)
    expect(canTransition('published', 'draft')).toBe(true)
    expect(canTransition('archived', 'published')).toBe(false)
    expect(canTransition('draft', 'draft')).toBe(false)
  })

  it('serves documents only after a clean scan', () => {
    expect(scanAllowsDownload('clean')).toBe(true)
    for (const status of ['pending', 'infected', 'failed'] as const) {
      expect(scanAllowsDownload(status)).toBe(false)
    }
    expect(requiresWatermark('restricted')).toBe(true)
    expect(requiresWatermark('confidential')).toBe(true)
    expect(requiresWatermark('internal')).toBe(false)
  })

  it('treats only an unexpired granted consent as active', () => {
    const now = '2026-12-01T00:00:00.000Z'
    expect(
      isConsentActive({ status: 'granted', expiresAt: null }, now),
    ).toBe(true)
    expect(
      isConsentActive(
        { status: 'granted', expiresAt: '2026-11-30T23:59:59.000Z' },
        now,
      ),
    ).toBe(false)
    expect(
      isConsentActive({ status: 'revoked', expiresAt: null }, now),
    ).toBe(false)
  })

  it('keeps import and backup status vocabularies in sync', () => {
    expect([...IMPORT_JOB_STATUS_VALUES]).toEqual([
      ...importJobStatusEnum.enumValues,
    ])
    expect([...IMPORT_ROW_STATUS_VALUES]).toEqual([
      ...importRowStatusEnum.enumValues,
    ])
    expect([...BACKUP_RUN_STATUS_VALUES]).toEqual([
      ...backupRunStatusEnum.enumValues,
    ])
    expect([...BACKUP_TRIGGER_VALUES]).toEqual([
      ...backupTriggerEnum.enumValues,
    ])
  })
})
