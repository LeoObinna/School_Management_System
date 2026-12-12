import { describe, expect, it } from 'vitest'
import {
  audienceAllows,
  audiencesForViewer,
  type ContentViewer,
} from '../audience'

function viewer(overrides: Partial<ContentViewer> = {}): ContentViewer {
  return {
    isStaff: false,
    teacherId: null,
    studentId: null,
    childCount: 0,
    ...overrides,
  }
}

describe('audiencesForViewer', () => {
  it('leaves staff unrestricted', () => {
    expect(audiencesForViewer(viewer({ isStaff: true }))).toBeNull()
  })

  it('scopes a parent to school-wide and parent notices', () => {
    expect(audiencesForViewer(viewer({ childCount: 2 }))).toEqual([
      'all',
      'parents',
    ])
  })

  it('scopes a student to school-wide and student notices', () => {
    expect(audiencesForViewer(viewer({ studentId: 'student-1' }))).toEqual([
      'all',
      'students',
    ])
  })

  it('scopes a teacher to school-wide, staff and teacher notices', () => {
    expect(audiencesForViewer(viewer({ teacherId: 'teacher-1' }))).toEqual([
      'all',
      'staff',
      'teachers',
    ])
  })

  it('falls back to school-wide notices for an unlinked account', () => {
    expect(audiencesForViewer(viewer())).toEqual(['all'])
  })
})

describe('audienceAllows', () => {
  it('allows any audience when the scope is unrestricted', () => {
    expect(audienceAllows(null, 'parents')).toBe(true)
    expect(audienceAllows(undefined, 'staff')).toBe(true)
  })

  it('allows an audience inside the scope', () => {
    expect(audienceAllows(['all', 'parents'], 'parents')).toBe(true)
    expect(audienceAllows(['all', 'parents'], 'all')).toBe(true)
  })

  it('rejects an audience outside the scope', () => {
    expect(audienceAllows(['all', 'parents'], 'students')).toBe(false)
    expect(audienceAllows(['all', 'parents'], 'staff')).toBe(false)
  })
})
