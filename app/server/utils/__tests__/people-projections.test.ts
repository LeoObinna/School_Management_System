import { describe, expect, it } from 'vitest'
import {
  projectStudent,
  projectStudentPage,
  studentScopeForRoles,
} from '../people-projections'

const student = {
  id: 's1',
  admissionNumber: 'VCS-001',
  firstName: 'Ada',
  lastName: 'Okafor',
  otherNames: null,
  gender: 'female',
  dateOfBirth: '2015-04-01',
  bloodGroup: 'O+',
  nationality: 'Nigerian',
  religion: 'Christianity',
  address: '12 Main Street',
  photoUrl: 'https://example.com/ada.jpg',
  status: 'active',
  currentClassId: 'c1',
  currentSectionId: 'sec1',
  enrolledAt: '2025-09-01',
  campusId: 'campus-main',
  entryType: 'new',
  exitReason: null,
  exitDate: null,
  exitNotes: 'Family relocation',
  createdAt: '2025-09-01T00:00:00.000Z',
  updatedAt: '2025-09-01T00:00:00.000Z',
  deletedAt: null,
  userId: 'u1',
}

describe('studentScopeForRoles', () => {
  it('gives gate scope to security and transport roles', () => {
    expect(studentScopeForRoles(['security'])).toBe('gate')
    expect(studentScopeForRoles(['transport_officer'])).toBe('gate')
  })

  it('applies the narrowest scope when roles are combined', () => {
    expect(studentScopeForRoles(['teacher', 'accountant'])).toBe('billing')
    expect(studentScopeForRoles(['accountant', 'security'])).toBe('gate')
    expect(studentScopeForRoles(['admin', 'teacher'])).toBe('academic')
  })

  it('keeps full records for admin, nurse and counsellor', () => {
    expect(studentScopeForRoles(['admin'])).toBe('full')
    expect(studentScopeForRoles(['nurse'])).toBe('full')
    expect(studentScopeForRoles(['counsellor'])).toBe('full')
  })

  it('defaults unknown roles to the narrowest scope', () => {
    expect(studentScopeForRoles(['mystery_role'])).toBe('gate')
  })
})

describe('projectStudent', () => {
  it('never exposes medical or home data to the gate', () => {
    const projected = projectStudent(student, 'gate')
    expect(projected.photoUrl).toBe(student.photoUrl)
    expect(projected.currentClassId).toBe('c1')
    expect(projected).not.toHaveProperty('bloodGroup')
    expect(projected).not.toHaveProperty('religion')
    expect(projected).not.toHaveProperty('address')
    expect(projected).not.toHaveProperty('exitNotes')
    expect(projected).not.toHaveProperty('dateOfBirth')
  })

  it('keeps billing identity only for the accountant', () => {
    const projected = projectStudent(student, 'billing')
    expect(projected.admissionNumber).toBe('VCS-001')
    expect(projected).not.toHaveProperty('bloodGroup')
    expect(projected).not.toHaveProperty('address')
    expect(projected).not.toHaveProperty('exitNotes')
  })

  it('keeps academic identity but not medical data for teachers', () => {
    const projected = projectStudent(student, 'academic')
    expect(projected.firstName).toBe('Ada')
    expect(projected.exitReason).toBeNull()
    expect(projected).not.toHaveProperty('bloodGroup')
    expect(projected).not.toHaveProperty('religion')
    expect(projected).not.toHaveProperty('address')
  })

  it('returns the full record only in full scope', () => {
    const projected = projectStudent(student, 'full')
    expect(projected.bloodGroup).toBe('O+')
    expect(projected.address).toBe('12 Main Street')
    expect(projected.exitNotes).toBe('Family relocation')
  })
})

describe('projectStudentPage', () => {
  it('projects every row and preserves meta', () => {
    const page = {
      data: [student, { ...student, id: 's2', bloodGroup: 'A+' }],
      meta: { page: 1, perPage: 20, total: 2, totalPages: 1 },
    }
    const result = projectStudentPage(page, 'gate')
    expect(result.data).toHaveLength(2)
    expect(result.data[0]).not.toHaveProperty('bloodGroup')
    expect(result.meta).toEqual(page.meta)
  })
})

describe('Phase 2 registration fields', () => {
  const registered = {
    ...student,
    familyId: 'f1',
    nin: '12345678901',
    stateOfOrigin: 'Lagos',
    consentPhoto: true,
    consentExcursion: false,
  }

  it('keeps NIN and origin away from teachers but shows photo and excursion consent', () => {
    const projected = projectStudent(registered, 'academic')
    expect(projected).not.toHaveProperty('nin')
    expect(projected).not.toHaveProperty('stateOfOrigin')
    expect(projected).not.toHaveProperty('familyId')
    expect(projected.consentPhoto).toBe(true)
    expect(projected.consentExcursion).toBe(false)
  })

  it('gives the bursar the family link for combined bills, nothing else new', () => {
    const projected = projectStudent(registered, 'billing')
    expect(projected.familyId).toBe('f1')
    expect(projected).not.toHaveProperty('nin')
    expect(projected).not.toHaveProperty('consentPhoto')
  })

  it('gives the gate none of the new fields', () => {
    const projected = projectStudent(registered, 'gate')
    for (const key of ['familyId', 'nin', 'stateOfOrigin', 'consentPhoto']) {
      expect(projected).not.toHaveProperty(key)
    }
  })

  it('returns all registration fields in full scope', () => {
    const projected = projectStudent(registered, 'full')
    expect(projected.nin).toBe('12345678901')
    expect(projected.familyId).toBe('f1')
  })
})
