import { describe, expect, it } from 'vitest'
import {
  canLinkProfile,
  missingRoleIds,
  profileLinks,
  rolesRequireMfa,
} from '../account-linking'

describe('profileLinks', () => {
  it('lists every record an invitation names', () => {
    expect(
      profileLinks({
        targetStudentId: 's1',
        targetParentId: 'p1',
        targetTeacherId: null,
        targetStaffProfileId: 'st1',
      }),
    ).toEqual([
      { kind: 'student', id: 's1' },
      { kind: 'parent', id: 'p1' },
      { kind: 'staff', id: 'st1' },
    ])
  })

  it('returns nothing when no record is named', () => {
    expect(profileLinks({})).toEqual([])
  })
})

describe('missingRoleIds', () => {
  it('returns only roles the account lacks, once each', () => {
    expect(missingRoleIds(['teacher'], ['parent', 'teacher', 'parent'])).toEqual([
      'parent',
    ])
  })

  it('returns nothing when the account already has every role', () => {
    expect(missingRoleIds(['parent', 'teacher'], ['parent'])).toEqual([])
  })
})

describe('canLinkProfile', () => {
  it('links an unlinked record', () => {
    expect(canLinkProfile(null, 'u1')).toBe(true)
  })

  it('accepts a record already linked to the same login', () => {
    expect(canLinkProfile('u1', 'u1')).toBe(true)
  })

  it('never moves a record to another login', () => {
    expect(canLinkProfile('u2', 'u1')).toBe(false)
  })
})

describe('rolesRequireMfa', () => {
  it('flags privileged roles', () => {
    expect(rolesRequireMfa(['parent', 'accountant'], ['accountant'])).toBe(true)
    expect(rolesRequireMfa(['parent', 'teacher'], ['accountant'])).toBe(false)
  })
})
