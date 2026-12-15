/**
 * Staff substitutions — transition policy and create validation.
 */
import { describe, expect, it } from 'vitest'
import { canTransitionSubstitution } from '../staff-substitutions'
import { substitutionCreateSchema } from '../../../shared/schemas'

const TEACHER = '11111111-1111-1111-1111-111111111111'
const SUBSTITUTE = '22222222-2222-2222-2222-222222222222'
const STAFF = '33333333-3333-3333-3333-333333333333'

describe('canTransitionSubstitution', () => {
  it('allows planned → confirmed/cancelled', () => {
    expect(canTransitionSubstitution('planned', 'confirmed')).toBe(true)
    expect(canTransitionSubstitution('planned', 'cancelled')).toBe(true)
  })

  it('allows confirmed → completed/cancelled', () => {
    expect(canTransitionSubstitution('confirmed', 'completed')).toBe(true)
    expect(canTransitionSubstitution('confirmed', 'cancelled')).toBe(true)
  })

  it('treats completed and cancelled as terminal', () => {
    expect(canTransitionSubstitution('completed', 'planned')).toBe(false)
    expect(canTransitionSubstitution('cancelled', 'confirmed')).toBe(false)
  })
})

describe('substitutionCreateSchema', () => {
  it('accepts a teacher absence', () => {
    const result = substitutionCreateSchema.safeParse({
      personType: 'teacher',
      teacherId: TEACHER,
      substituteTeacherId: SUBSTITUTE,
      date: '2026-11-10',
    })
    expect(result.success).toBe(true)
  })

  it('rejects both absent-person fields', () => {
    const result = substitutionCreateSchema.safeParse({
      personType: 'teacher',
      teacherId: TEACHER,
      staffProfileId: STAFF,
      substituteTeacherId: SUBSTITUTE,
      date: '2026-11-10',
    })
    expect(result.success).toBe(false)
  })

  it('rejects a teacher substituting for themselves', () => {
    const result = substitutionCreateSchema.safeParse({
      personType: 'teacher',
      teacherId: TEACHER,
      substituteTeacherId: TEACHER,
      date: '2026-11-10',
    })
    expect(result.success).toBe(false)
  })
})
