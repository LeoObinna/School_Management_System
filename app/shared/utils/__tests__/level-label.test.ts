import { describe, expect, it } from 'vitest'
import { formatLevelLabel } from '../level-label'

describe('formatLevelLabel', () => {
  it('maps known level codes to full names', () => {
    expect(formatLevelLabel('nursery')).toBe('Nursery')
    expect(formatLevelLabel('primary')).toBe('Primary')
    expect(formatLevelLabel('jss')).toBe('Junior Secondary (JSS)')
    expect(formatLevelLabel('SSS')).toBe('Senior Secondary (SSS)')
    expect(formatLevelLabel(' ss ')).toBe('Senior Secondary (SS)')
  })

  it('title-cases unknown values without lowering existing capitals', () => {
    expect(formatLevelLabel('upper basic')).toBe('Upper Basic')
    expect(formatLevelLabel('IGCSE track')).toBe('IGCSE Track')
  })

  it('returns null for missing or blank levels', () => {
    expect(formatLevelLabel(null)).toBeNull()
    expect(formatLevelLabel(undefined)).toBeNull()
    expect(formatLevelLabel('   ')).toBeNull()
  })
})
