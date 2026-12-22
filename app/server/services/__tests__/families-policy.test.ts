import { describe, expect, it } from 'vitest'
import { familyColumns, nextFamilyNumber } from '../families'
import { changedFieldNames } from '../people-records'

describe('nextFamilyNumber', () => {
  it('starts at FAM-0001', () => {
    expect(nextFamilyNumber(null)).toBe('FAM-0001')
  })

  it('follows the highest existing number', () => {
    expect(nextFamilyNumber('FAM-0041')).toBe('FAM-0042')
    expect(nextFamilyNumber('FAM-9999')).toBe('FAM-10000')
  })
})

describe('familyColumns', () => {
  const now = '2026-12-21T10:00:00.000Z'

  it('stamps the fee-policy acceptance time', () => {
    expect(familyColumns({ feePolicyAccepted: true }, now)).toEqual({ feePolicyAcceptedAt: now })
  })

  it('clears the acceptance when withdrawn and leaves it alone when not sent', () => {
    expect(familyColumns({ feePolicyAccepted: false }, now)).toEqual({ feePolicyAcceptedAt: null })
    expect(familyColumns({ name: 'The Bello family' }, now)).toEqual({ name: 'The Bello family' })
  })
})

describe('changedFieldNames', () => {
  it('lists field names only, never values, for the audit log', () => {
    expect(
      changedFieldNames({ nin: '12345678901', bankAccountNumber: '0123456789', tin: undefined }),
    ).toEqual(['bankAccountNumber', 'nin'])
  })
})
