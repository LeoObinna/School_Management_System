import { describe, expect, it } from 'vitest'
import { defaultTermDueDate } from '../utils/due-date'

const today = new Date('2027-01-05T10:00:00Z')

describe('defaultTermDueDate', () => {
  it('is two weeks after the term starts', () => {
    expect(defaultTermDueDate('2027-01-10', today)).toBe('2027-01-24')
  })

  it('gives at least a week when billing runs late in the term', () => {
    expect(defaultTermDueDate('2026-09-01', today)).toBe('2027-01-12')
  })

  it('falls back to two weeks from today when the term has no start date', () => {
    expect(defaultTermDueDate(null, today)).toBe('2027-01-19')
    expect(defaultTermDueDate('not a date', today)).toBe('2027-01-19')
  })
})
