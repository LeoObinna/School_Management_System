import { describe, expect, it } from 'vitest'
import {
  percentageFromScoreLines,
  positionFor,
  rankByPercentage,
  roundTo,
} from '../gradebook'
import { canTransitionResult } from '../result-flow'

describe('percentageFromScoreLines', () => {
  it('weights by total score over total maximum', () => {
    expect(
      percentageFromScoreLines([
        { score: 8000, maxScore: 10000 },
        { score: 9000, maxScore: 10000 },
      ]),
    ).toBe(85)
  })

  it('returns 0 when nothing has been marked', () => {
    expect(percentageFromScoreLines([])).toBe(0)
    expect(percentageFromScoreLines([{ score: 0, maxScore: 0 }])).toBe(0)
  })
})

describe('rankByPercentage', () => {
  it('uses competition ranking and shares tied positions', () => {
    const positions = rankByPercentage([
      { id: 'a', percentage: 80 },
      { id: 'b', percentage: 80 },
      { id: 'c', percentage: 90 },
      { id: 'd', percentage: 70 },
    ])
    expect(positions.get('c')).toBe(1)
    expect(positions.get('a')).toBe(2)
    expect(positions.get('b')).toBe(2)
    expect(positions.get('d')).toBe(4)
  })

  it('compares percentages at two decimals', () => {
    const positions = rankByPercentage([
      { id: 'a', percentage: 79.996 },
      { id: 'b', percentage: 79.995 },
    ])
    expect(roundTo(79.996)).toBe(80)
    expect(positions.get('a')).toBe(1)
    expect(positions.get('b')).toBe(1)
  })
})

describe('positionFor', () => {
  it('returns position and cohort size for a marked student', () => {
    expect(
      positionFor(
        [
          { id: 'a', percentage: 90 },
          { id: 'b', percentage: 75 },
          { id: 'c', percentage: 60 },
        ],
        'b',
      ),
    ).toEqual({ position: 2, outOf: 3 })
  })

  it('ignores unmarked students and unknown ids', () => {
    expect(
      positionFor(
        [
          { id: 'a', percentage: 0 },
          { id: 'b', percentage: 0 },
        ],
        'a',
      ),
    ).toBeNull()
    expect(
      positionFor([{ id: 'a', percentage: 50 }], 'missing'),
    ).toBeNull()
  })
})

describe('canTransitionResult', () => {
  it('allows exactly one forward step', () => {
    expect(canTransitionResult('draft', 'submitted')).toBe(true)
    expect(canTransitionResult('submitted', 'approved')).toBe(true)
    expect(canTransitionResult('approved', 'published')).toBe(true)
  })

  it('rejects skips, reversals and repeats', () => {
    expect(canTransitionResult('draft', 'approved')).toBe(false)
    expect(canTransitionResult('draft', 'published')).toBe(false)
    expect(canTransitionResult('submitted', 'draft')).toBe(false)
    expect(canTransitionResult('published', 'published')).toBe(false)
  })
})
