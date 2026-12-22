import { describe, expect, it } from 'vitest'
import {
  canDeactivateFromRegister,
  registerRowForTeacher,
  sharedFieldUpdate,
} from '../staff-register'

describe('sharedFieldUpdate', () => {
  it('copies only identity and contact fields shared by both records', () => {
    expect(
      sharedFieldUpdate({
        firstName: 'Ada',
        phone: '+2348030000000',
        specialization: 'Maths',
        jobTitle: 'Bursar',
      }),
    ).toEqual({ firstName: 'Ada', phone: '+2348030000000' })
  })

  it('skips undefined keys but keeps explicit nulls so a clear is copied', () => {
    expect(sharedFieldUpdate({ email: undefined, otherNames: null })).toEqual({
      otherNames: null,
    })
  })

  it('carries deactivation across', () => {
    expect(sharedFieldUpdate({ isActive: false })).toEqual({ isActive: false })
  })
})

describe('registerRowForTeacher', () => {
  it('builds a teaching register row linked to the teacher', () => {
    const row = registerRowForTeacher('t-1', {
      staffNumber: 'T010',
      firstName: 'Bola',
      lastName: 'Ade',
      specialization: 'English',
    })
    expect(row).toEqual({
      staffNumber: 'T010',
      firstName: 'Bola',
      lastName: 'Ade',
      teacherId: 't-1',
      staffCategory: 'teaching',
      jobTitle: 'Teacher',
    })
  })
})

describe('canDeactivateFromRegister', () => {
  it('refuses teaching rows linked to a teacher', () => {
    expect(
      canDeactivateFromRegister({ staffCategory: 'teaching', teacherId: 't-1' }),
    ).toBe(false)
  })

  it('allows non-teaching rows', () => {
    expect(
      canDeactivateFromRegister({ staffCategory: 'non_teaching', teacherId: null }),
    ).toBe(true)
  })
})
