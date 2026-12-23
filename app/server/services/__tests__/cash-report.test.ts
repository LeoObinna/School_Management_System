import { describe, expect, it } from 'vitest'
import { lagosDayWindow, todayInLagos } from '../cash-report'

describe('daily cash report day window', () => {
  it('covers one Lagos day (UTC+1)', () => {
    expect(lagosDayWindow('2027-01-15')).toEqual({
      start: '2027-01-14T23:00:00.000Z',
      end: '2027-01-15T23:00:00.000Z',
    })
  })

  it('treats 23:30 UTC as the next day in Lagos', () => {
    expect(todayInLagos(new Date('2027-01-15T23:30:00Z'))).toBe('2027-01-16')
    expect(todayInLagos(new Date('2027-01-15T10:00:00Z'))).toBe('2027-01-15')
  })
})
