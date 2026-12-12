/**
 * Pure security helpers (no D1 runtime): lateness and net presence.
 */
import { describe, it, expect } from 'vitest'
import {
  generatePickupCode,
  isLateCheckIn,
  latestDirection,
  summarizeStaffDay,
  todayIso,
} from '../security'

describe('isLateCheckIn', () => {
  it('flags a check-in after the official start time', () => {
    expect(isLateCheckIn('2026-12-11T07:45:00.000Z', '07:30')).toBe(true)
  })

  it('accepts a check-in at or before the start time', () => {
    expect(isLateCheckIn('2026-12-11T07:30:00.000Z', '07:30')).toBe(false)
    expect(isLateCheckIn('2026-12-11T06:59:00.000Z', '07:30')).toBe(false)
  })

  it('defaults to 07:30 and tolerates malformed timestamps', () => {
    expect(isLateCheckIn('2026-12-11T08:00:00.000Z')).toBe(true)
    expect(isLateCheckIn('not-a-date')).toBe(false)
  })
})

describe('latestDirection', () => {
  it('returns null for an empty log', () => {
    expect(latestDirection([])).toBeNull()
  })

  it('returns the most recent direction regardless of input order', () => {
    expect(
      latestDirection([
        { direction: 'out', occurredAt: '2026-12-11T15:00:00.000Z' },
        { direction: 'in', occurredAt: '2026-12-11T07:30:00.000Z' },
        { direction: 'out', occurredAt: '2026-12-11T12:00:00.000Z' },
      ]),
    ).toBe('out')
  })
})

describe('todayIso', () => {
  it('returns a YYYY-MM-DD date', () => {
    expect(todayIso()).toMatch(/^\d{4}-\d{2}-\d{2}$/)
  })
})

describe('generatePickupCode', () => {
  it('returns a numeric PIN of the requested length', () => {
    expect(generatePickupCode()).toMatch(/^\d{6}$/)
    expect(generatePickupCode(4)).toMatch(/^\d{4}$/)
  })
})

describe('summarizeStaffDay', () => {
  it('computes first-in, last-out, hours, lateness and early departure', () => {
    const summary = summarizeStaffDay([
      { direction: 'in', occurredAt: '2026-12-11T07:45:00.000Z' },
      { direction: 'out', occurredAt: '2026-12-11T14:00:00.000Z' },
    ])
    expect(summary.firstIn).toBe('2026-12-11T07:45:00.000Z')
    expect(summary.lastOut).toBe('2026-12-11T14:00:00.000Z')
    expect(summary.late).toBe(true)
    expect(summary.earlyDeparture).toBe(true)
    expect(summary.hoursWorked).toBe(6.25)
  })

  it('does not flag early departure when still on campus', () => {
    const summary = summarizeStaffDay([
      { direction: 'in', occurredAt: '2026-12-11T07:00:00.000Z' },
    ])
    expect(summary.lastOut).toBeNull()
    expect(summary.earlyDeparture).toBe(false)
    expect(summary.hoursWorked).toBe(0)
  })
})
