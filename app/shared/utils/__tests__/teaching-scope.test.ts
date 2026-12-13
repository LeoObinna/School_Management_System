import { describe, expect, it } from 'vitest'
import {
  assignmentCovers,
  canModerateExamPaper,
  departmentCoversSubjects,
  hasTeachingAssignment,
  isDepartmentScopedModerator,
  type TeachingAssignment,
} from '../teaching-scope'

const assigned: TeachingAssignment = {
  sessionId: 's-1',
  classId: 'c-1',
  sectionId: 'sec-a',
  subjectId: 'sub-1',
}

describe('assignmentCovers', () => {
  it('matches the assigned session, class and subject', () => {
    expect(
      assignmentCovers(assigned, {
        sessionId: 's-1',
        classId: 'c-1',
        subjectId: 'sub-1',
        sectionId: 'sec-a',
      }),
    ).toBe(true)
  })

  it('denies another session, class or subject', () => {
    expect(
      assignmentCovers(assigned, { sessionId: 's-2', classId: 'c-1' }),
    ).toBe(false)
    expect(
      assignmentCovers(assigned, { sessionId: 's-1', classId: 'c-2' }),
    ).toBe(false)
    expect(
      assignmentCovers(assigned, {
        sessionId: 's-1',
        classId: 'c-1',
        subjectId: 'sub-2',
      }),
    ).toBe(false)
  })

  it('treats a whole-class assignment as covering every section', () => {
    const wholeClass: TeachingAssignment = { ...assigned, sectionId: null }
    expect(
      assignmentCovers(wholeClass, {
        sessionId: 's-1',
        classId: 'c-1',
        sectionId: 'sec-b',
      }),
    ).toBe(true)
  })

  it('denies a section-specific assignment for another section', () => {
    expect(
      assignmentCovers(assigned, {
        sessionId: 's-1',
        classId: 'c-1',
        sectionId: 'sec-b',
      }),
    ).toBe(false)
  })
})

describe('hasTeachingAssignment', () => {
  const target = {
    sessionId: 's-1',
    classId: 'c-1',
    subjectId: 'sub-1',
    sectionId: 'sec-a',
  }

  it('allows the assigned teacher', () => {
    expect(hasTeachingAssignment([assigned], target)).toBe(true)
  })

  it('denies another teacher who only teaches a different subject', () => {
    const otherTeacher: TeachingAssignment = {
      ...assigned,
      subjectId: 'sub-2',
    }
    expect(hasTeachingAssignment([otherTeacher], target)).toBe(false)
  })

  it('denies an empty assignment set', () => {
    expect(hasTeachingAssignment([], target)).toBe(false)
  })
})

describe('department moderation scope', () => {
  it('scopes only the Head of Department role', () => {
    expect(isDepartmentScopedModerator(['head_of_department'])).toBe(true)
    expect(
      isDepartmentScopedModerator(['head_of_department', 'exam_officer']),
    ).toBe(false)
    expect(isDepartmentScopedModerator(['admin'])).toBe(false)
  })

  it('requires every subject to belong to the department', () => {
    expect(departmentCoversSubjects('d-1', ['d-1', 'd-1'])).toBe(true)
    expect(departmentCoversSubjects('d-1', ['d-1', 'd-2'])).toBe(false)
    expect(departmentCoversSubjects('d-1', ['d-1', null])).toBe(false)
    expect(departmentCoversSubjects(null, ['d-1'])).toBe(false)
    expect(departmentCoversSubjects('d-1', [])).toBe(false)
  })

  it('lets school-wide roles moderate any paper', () => {
    expect(
      canModerateExamPaper({
        roleSlugs: ['exam_officer'],
        departmentId: null,
        subjectDepartmentIds: ['d-2'],
      }),
    ).toBe(true)
  })

  it('denies a HoD moderating another department', () => {
    expect(
      canModerateExamPaper({
        roleSlugs: ['head_of_department'],
        departmentId: 'd-1',
        subjectDepartmentIds: ['d-2'],
      }),
    ).toBe(false)
  })
})
