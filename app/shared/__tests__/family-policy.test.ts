import { describe, expect, it } from 'vitest'
import { isFamilyHousehold, isRegisteredPupil } from '../utils/family-policy'

describe('family policy', () => {
  it('counts admitted, enrolled and active pupils as registered', () => {
    expect(['admitted', 'enrolled', 'active'].every(isRegisteredPupil)).toBe(true)
    expect(['applicant', 'graduated', 'transferred', 'withdrawn', 'archived'].some(isRegisteredPupil)).toBe(false)
  })

  it('needs two or more registered pupils to be a family', () => {
    expect(isFamilyHousehold([])).toBe(false)
    expect(isFamilyHousehold(['active'])).toBe(false)
    expect(isFamilyHousehold(['active', 'graduated'])).toBe(false)
    expect(isFamilyHousehold(['active', 'admitted'])).toBe(true)
  })
})
