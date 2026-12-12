import { describe, expect, it } from 'vitest'
import {
  computeDayHours,
  countLeaveDays,
  dateWithin,
  eachDay,
  earlyDepartureMinutesFor,
  lateMinutesFor,
  minutesBetween,
} from '../staff-hours'

describe('countLeaveDays', () => {
  it('counts inclusive days', () => {
    expect(countLeaveDays('2026-12-01', '2026-12-03')).toBe(3)
    expect(countLeaveDays('2026-12-01', '2026-12-01')).toBe(1)
  })

  it('returns 0 for an inverted range', () => {
    expect(countLeaveDays('2026-12-05', '2026-12-01')).toBe(0)
  })
})

describe('minutesBetween', () => {
  it('computes whole minutes', () => {
    expect(
      minutesBetween('2026-12-01T07:30:00.000Z', '2026-12-01T15:00:00.000Z'),
    ).toBe(450)
  })

  it('returns 0 for an invalid interval', () => {
    expect(minutesBetween('2026-12-01T15:00:00.000Z', '2026-12-01T07:30:00.000Z')).toBe(0)
  })
})

describe('lateMinutesFor', () => {
  it('counts minutes past the expected start', () => {
    expect(lateMinutesFor('2026-12-01T07:45:00.000Z', '07:30')).toBe(15)
  })

  it('is zero when early', () => {
    expect(lateMinutesFor('2026-12-01T07:10:00.000Z', '07:30')).toBe(0)
  })
})

describe('earlyDepartureMinutesFor', () => {
  it('counts minutes before the expected end', () => {
    expect(earlyDepartureMinutesFor('2026-12-01T15:00:00.000Z', '15:30')).toBe(30)
  })

  it('is zero when leaving late', () => {
    expect(earlyDepartureMinutesFor('2026-12-01T16:00:00.000Z', '15:30')).toBe(0)
  })
})

describe('computeDayHours', () => {
  it('sums closed in/out intervals only', () => {
    const result = computeDayHours(
      [
        { direction: 'in', occurredAt: '2026-12-01T07:30:00.000Z' },
        { direction: 'out', occurredAt: '2026-12-01T10:00:00.000Z' },
        { direction: 'in', occurredAt: '2026-12-01T11:00:00.000Z' },
        { direction: 'out', occurredAt: '2026-12-01T15:00:00.000Z' },
        { direction: 'in', occurredAt: '2026-12-02T07:30:00.000Z' },
      ],
      '2026-12-01',
    )
    expect(result.workedMinutes).toBe(150 + 240)
    expect(result.firstIn).toBe('2026-12-01T07:30:00.000Z')
    expect(result.lastOut).toBe('2026-12-01T15:00:00.000Z')
  })

  it('ignores an unmatched final check-in', () => {
    const result = computeDayHours(
      [{ direction: 'in', occurredAt: '2026-12-01T07:30:00.000Z' }],
      '2026-12-01',
    )
    expect(result.workedMinutes).toBe(0)
    expect(result.firstIn).toBe('2026-12-01T07:30:00.000Z')
    expect(result.lastOut).toBeNull()
  })
})

describe('eachDay', () => {
  it('lists inclusive days', () => {
    expect(eachDay('2026-12-01', '2026-12-03')).toEqual([
      '2026-12-01',
      '2026-12-02',
      '2026-12-03',
    ])
  })
})

describe('dateWithin', () => {
  it('checks inclusive range membership', () => {
    expect(dateWithin('2026-12-02', '2026-12-01', '2026-12-03')).toBe(true)
    expect(dateWithin('2026-12-04', '2026-12-01', '2026-12-03')).toBe(false)
  })
})
