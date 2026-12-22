import { describe, expect, it } from 'vitest'
import {
  AllocationError,
  allocateOldestFirst,
  linesTotal,
  structureApplies,
  termBillLines,
  type BillingFeeItem,
  type BillingStructure,
} from '../utils/billing-policy'

const base: BillingStructure = {
  id: 's',
  classId: null,
  termId: null,
  isActive: true,
  approvalStatus: 'approved',
}

describe('structureApplies', () => {
  it('charges every class and term when neither is set', () => {
    expect(structureApplies(base, 'p1', 't1')).toBe(true)
  })

  it('respects class, term, approval and active flags', () => {
    expect(structureApplies({ ...base, classId: 'p2' }, 'p1', 't1')).toBe(false)
    expect(structureApplies({ ...base, termId: 't2' }, 'p1', 't1')).toBe(false)
    expect(structureApplies({ ...base, approvalStatus: 'pending' }, 'p1', 't1')).toBe(false)
    expect(structureApplies({ ...base, isActive: false }, 'p1', 't1')).toBe(false)
  })
})

describe('termBillLines', () => {
  const structures: BillingStructure[] = [
    { ...base, id: 'tuition-p1', classId: 'p1' },
    { ...base, id: 'levy-all' },
    { ...base, id: 'first-term-only', termId: 't1' },
    { ...base, id: 'tuition-jss1', classId: 'jss1' },
  ]
  const items: BillingFeeItem[] = [
    { id: 'i1', feeStructureId: 'tuition-p1', name: 'Tuition', amount: 9_000_000, isOptional: false },
    { id: 'i2', feeStructureId: 'tuition-p1', name: 'Lunch', amount: 2_000_000, isOptional: true },
    { id: 'i3', feeStructureId: 'levy-all', name: 'Development levy', amount: 500_000, isOptional: false },
    { id: 'i4', feeStructureId: 'first-term-only', name: 'Admission pack', amount: 1_500_000, isOptional: false },
    { id: 'i5', feeStructureId: 'tuition-jss1', name: 'JSS tuition', amount: 12_000_000, isOptional: false },
  ]

  it('combines class and school-wide structures and leaves optional items off', () => {
    const lines = termBillLines(structures, items, 'p1', 't2')
    expect(lines.map((l) => l.description)).toEqual(['Tuition', 'Development levy'])
    expect(linesTotal(lines)).toBe(9_500_000)
  })

  it('adds term-specific items only in that term', () => {
    const lines = termBillLines(structures, items, 'p1', 't1')
    expect(lines.map((l) => l.description)).toContain('Admission pack')
  })

  it('returns nothing for a class with no structure of its own when only class-specific ones exist', () => {
    expect(termBillLines([structures[0]!], items, 'nursery1', 't1')).toEqual([])
  })
})

describe('allocateOldestFirst', () => {
  const invoices = [
    { id: 'new', issueDate: '2026-09-10', createdAt: '2026-09-10T08:00:00Z', availableKobo: 10_000 },
    { id: 'old', issueDate: '2026-04-01', createdAt: '2026-04-01T08:00:00Z', availableKobo: 3_000 },
    { id: 'paid', issueDate: '2026-01-05', createdAt: '2026-01-05T08:00:00Z', availableKobo: 0 },
  ]

  it('clears the oldest balance first, then the newer one', () => {
    expect(allocateOldestFirst(invoices, 5_000)).toEqual([
      { invoiceId: 'old', amountKobo: 3_000 },
      { invoiceId: 'new', amountKobo: 2_000 },
    ])
  })

  it('pays only the oldest invoice when the amount fits there', () => {
    expect(allocateOldestFirst(invoices, 1_000)).toEqual([{ invoiceId: 'old', amountKobo: 1_000 }])
  })

  it('refuses more than the family owes, and non-positive amounts', () => {
    expect(() => allocateOldestFirst(invoices, 13_001)).toThrow(AllocationError)
    expect(() => allocateOldestFirst(invoices, 0)).toThrow(AllocationError)
    expect(() => allocateOldestFirst([], 1)).toThrow('nothing left to pay')
  })

  it('accepts exactly what is owed', () => {
    const result = allocateOldestFirst(invoices, 13_000)
    expect(result.reduce((s, a) => s + a.amountKobo, 0)).toBe(13_000)
  })
})
