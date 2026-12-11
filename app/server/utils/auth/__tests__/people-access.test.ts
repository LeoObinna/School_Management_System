/**
 * Unit tests for the people-directory row-level rules (README §7).
 *
 * The predicates are pure, so the parent/teacher/student/staff matrix is
 * verified without D1.
 */
import { describe, expect, it } from 'vitest'
import {
  canReadParentRow,
  canReadStudentRow,
  studentDirectoryFilter,
  type PeopleAccess,
} from '../people-access'

function access(overrides: Partial<PeopleAccess> = {}): PeopleAccess {
  return {
    userId: 'user-1',
    isStaff: false,
    studentId: null,
    parentId: null,
    childIds: [],
    taughtClassIds: [],
    ...overrides,
  }
}

describe('canReadStudentRow', () => {
  const row = { id: 'student-2', currentClassId: 'class-a' }

  it('lets staff read every student', () => {
    expect(canReadStudentRow(access({ isStaff: true }), row)).toBe(true)
  })

  it('lets a parent read only linked children', () => {
    expect(
      canReadStudentRow(access({ parentId: 'p1', childIds: ['student-2'] }), row),
    ).toBe(true)
    expect(
      canReadStudentRow(access({ parentId: 'p1', childIds: ['student-9'] }), row),
    ).toBe(false)
  })

  it('lets a teacher read only students in taught classes', () => {
    expect(
      canReadStudentRow(access({ taughtClassIds: ['class-a'] }), row),
    ).toBe(true)
    expect(
      canReadStudentRow(access({ taughtClassIds: ['class-b'] }), row),
    ).toBe(false)
  })

  it('lets a student read only themself', () => {
    expect(
      canReadStudentRow(access({ studentId: 'student-2' }), row),
    ).toBe(true)
    expect(
      canReadStudentRow(access({ studentId: 'student-3' }), row),
    ).toBe(false)
  })

  it('denies a caller with no business scope', () => {
    expect(canReadStudentRow(access(), row)).toBe(false)
  })
})

describe('canReadParentRow', () => {
  const row = { id: 'parent-1', userId: 'user-1' }

  it('lets staff read every guardian', () => {
    expect(canReadParentRow(access({ isStaff: true }), row)).toBe(true)
  })

  it('lets a guardian read only their own record', () => {
    expect(canReadParentRow(access({ parentId: 'parent-1' }), row)).toBe(true)
    expect(canReadParentRow(access({ parentId: 'parent-2' }), row)).toBe(false)
  })

  it('denies a teacher-looking-up-guardians scope', () => {
    expect(canReadParentRow(access(), row)).toBe(false)
  })
})

describe('studentDirectoryFilter', () => {
  it('returns no constraint for staff', () => {
    expect(studentDirectoryFilter(access({ isStaff: true }))).toBeUndefined()
  })

  it('returns a constraint for scoped callers', () => {
    expect(studentDirectoryFilter(access({ childIds: ['s1'] }))).toBeDefined()
    expect(studentDirectoryFilter(access())).toBeDefined()
  })
})
