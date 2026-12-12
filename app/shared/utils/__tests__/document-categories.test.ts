import { describe, expect, it } from 'vitest'
import {
  DOCUMENT_CATEGORIES,
  DOCUMENT_CATEGORY_GROUPS,
  DOCUMENT_EXPIRY_WARNING_DAYS,
} from '../document-categories'

describe('document catalogue', () => {
  it('includes dedicated HR, medical and finance groups', () => {
    const groups = DOCUMENT_CATEGORY_GROUPS.map((g) => g.group)
    expect(groups).toContain('staff')
    expect(groups).toContain('medical')
    expect(groups).toContain('finance')
  })

  it('has unique category labels', () => {
    expect(new Set(DOCUMENT_CATEGORIES).size).toBe(DOCUMENT_CATEGORIES.length)
  })

  it('flattens every group category', () => {
    const expected = DOCUMENT_CATEGORY_GROUPS.reduce(
      (sum, group) => sum + group.categories.length,
      0,
    )
    expect(DOCUMENT_CATEGORIES).toHaveLength(expected)
  })

  it('warns 30 days before expiry', () => {
    expect(DOCUMENT_EXPIRY_WARNING_DAYS).toBe(30)
  })
})
