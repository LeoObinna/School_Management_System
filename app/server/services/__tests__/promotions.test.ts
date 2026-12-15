/**
 * Student lifecycle — promotion policy.
 *
 * Covers the pure next-class lookup and the validation rules that stop
 * an invalid year-end run before any database write.
 */
import { describe, expect, it } from 'vitest'
import { nextClassForClass } from '../promotions'
import { promotionRunSchema } from '../../../shared/schemas'

const CLASSES = [
  { id: 'p1', name: 'Primary 1', sequence: 1, campusId: 'main' },
  { id: 'p2', name: 'Primary 2', sequence: 2, campusId: 'main' },
  { id: 'p3', name: 'Primary 3', sequence: 3, campusId: 'main' },
  { id: 's1', name: 'Secondary 1', sequence: 10, campusId: 'annex' },
]

describe('nextClassForClass', () => {
  it('picks the next class by sequence in the same campus', () => {
    expect(nextClassForClass(CLASSES, 'p1')?.id).toBe('p2')
    expect(nextClassForClass(CLASSES, 'p2')?.id).toBe('p3')
  })

  it('returns null at the top of a campus', () => {
    expect(nextClassForClass(CLASSES, 'p3')).toBeNull()
    expect(nextClassForClass(CLASSES, 'missing')).toBeNull()
  })

  it('does not cross campuses', () => {
    expect(nextClassForClass(CLASSES, 's1')).toBeNull()
  })
})

describe('promotionRunSchema', () => {
  const base = {
    fromSessionId: '11111111-1111-1111-1111-111111111111',
    toSessionId: '22222222-2222-2222-2222-222222222222',
    effectiveDate: '2026-09-01',
    students: [
      {
        studentId: '33333333-3333-3333-3333-333333333333',
        outcome: 'promote' as const,
      },
    ],
  }

  it('accepts a valid run', () => {
    expect(promotionRunSchema.safeParse(base).success).toBe(true)
  })

  it('rejects the same source and target session', () => {
    expect(
      promotionRunSchema.safeParse({
        ...base,
        toSessionId: base.fromSessionId,
      }).success,
    ).toBe(false)
  })

  it('rejects duplicate students', () => {
    expect(
      promotionRunSchema.safeParse({
        ...base,
        students: [base.students[0], base.students[0]],
      }).success,
    ).toBe(false)
  })

  it('rejects a skipped student with a target class', () => {
    expect(
      promotionRunSchema.safeParse({
        ...base,
        students: [
          {
            ...base.students[0],
            outcome: 'skip',
            toClassId: '44444444-4444-4444-4444-444444444444',
          },
        ],
      }).success,
    ).toBe(false)
  })
})
