/**
 * Unit tests for the pure fee-policy arithmetic in
 * shared/utils/fee-policies.ts (no DB / no plugins).
 */
import { describe, expect, it } from 'vitest'
import {
  addDays,
  allocatePaymentToInstalments,
  computeDiscountBreakdown,
  instalmentIsOverdue,
  percentBasisOfKobo,
  shouldHoldReportCard,
  splitInstalments,
} from '../../../shared/utils/fee-policies'
import type { DiscountGrant } from '../../../shared/utils/fee-policies'

function grant(over: Partial<DiscountGrant>): DiscountGrant {
  return {
    id: over.id ?? 'g1',
    name: over.name ?? 'Grant',
    type: over.type ?? 'scholarship',
    amountKobo: over.amountKobo ?? null,
    percentBasisPoints: over.percentBasisPoints ?? null,
  }
}

describe('percentBasisOfKobo', () => {
  it('computes whole-kobo percentages floored', () => {
    expect(percentBasisOfKobo(100_000, 1250)).toBe(12_500) // 12.5%
    expect(percentBasisOfKobo(1000, 10000)).toBe(1000) // 100%
    expect(percentBasisOfKobo(333, 1000)).toBe(33) // 10% floored
  })
  it('returns 0 for non-positive basis points', () => {
    expect(percentBasisOfKobo(1000, 0)).toBe(0)
    expect(percentBasisOfKobo(1000, -500)).toBe(0)
  })
})

describe('addDays', () => {
  it('advances UTC dates', () => {
    expect(addDays('2025-01-01', 30)).toBe('2025-01-31')
    expect(addDays('2025-01-01', 31)).toBe('2025-02-01')
    expect(addDays('2024-02-28', 1)).toBe('2024-02-29') // leap year
  })
  it('throws on invalid dates', () => {
    expect(() => addDays('not-a-date', 1)).toThrow()
  })
})

describe('computeDiscountBreakdown', () => {
  it('applies a fixed scholarship grant', () => {
    const out = computeDiscountBreakdown({
      subtotalKobo: 100_000,
      grants: [grant({ amountKobo: 20_000 })],
      siblingDiscountPercent: 0,
      hasSibling: false,
    })
    expect(out.totalDiscountKobo).toBe(20_000)
    expect(out.lines).toHaveLength(1)
    expect(out.lines[0]?.type).toBe('scholarship')
  })

  it('applies a percentage grant to the subtotal', () => {
    const out = computeDiscountBreakdown({
      subtotalKobo: 100_000,
      grants: [grant({ percentBasisPoints: 1500 })], // 15%
      siblingDiscountPercent: 0,
      hasSibling: false,
    })
    expect(out.totalDiscountKobo).toBe(15_000)
  })

  it('applies the sibling discount when a sibling is enrolled', () => {
    const out = computeDiscountBreakdown({
      subtotalKobo: 100_000,
      grants: [],
      siblingDiscountPercent: 10,
      hasSibling: true,
    })
    expect(out.totalDiscountKobo).toBe(10_000)
    expect(out.lines[0]?.type).toBe('sibling')
  })

  it('skips the sibling discount when percent is 0 or no sibling', () => {
    const noPercent = computeDiscountBreakdown({
      subtotalKobo: 100_000,
      grants: [],
      siblingDiscountPercent: 0,
      hasSibling: true,
    })
    expect(noPercent.lines).toHaveLength(0)

    const noSibling = computeDiscountBreakdown({
      subtotalKobo: 100_000,
      grants: [],
      siblingDiscountPercent: 10,
      hasSibling: false,
    })
    expect(noSibling.lines).toHaveLength(0)
  })

  it('caps total discount at the subtotal (truncating the last line)', () => {
    const out = computeDiscountBreakdown({
      subtotalKobo: 100_000,
      grants: [
        grant({ id: 'a', amountKobo: 60_000 }),
        grant({ id: 'b', amountKobo: 60_000 }),
      ],
      siblingDiscountPercent: 50,
      hasSibling: true,
    })
    expect(out.totalDiscountKobo).toBe(100_000)
    // 60k + 40k (truncated); sibling gets nothing because room is exhausted
    expect(out.lines.map((l) => l.amountKobo)).toEqual([60_000, 40_000])
    expect(out.lines.every((l) => l.amountKobo >= 0)).toBe(true)
  })

  it('returns nothing when subtotal is non-positive', () => {
    const out = computeDiscountBreakdown({
      subtotalKobo: 0,
      grants: [grant({ amountKobo: 5_000 })],
      siblingDiscountPercent: 10,
      hasSibling: true,
    })
    expect(out.totalDiscountKobo).toBe(0)
    expect(out.lines).toHaveLength(0)
  })
})

describe('splitInstalments', () => {
  it('splits evenly with the remainder on the last instalment', () => {
    const plan = splitInstalments({
      totalKobo: 100_000,
      count: 3,
      firstDueDate: '2025-01-15',
      intervalDays: 30,
    })
    expect(plan).toHaveLength(3)
    expect(plan.map((p) => p.amountKobo)).toEqual([33_333, 33_333, 33_334])
    expect(plan.reduce((s, p) => s + p.amountKobo, 0)).toBe(100_000)
    expect(plan.map((p) => p.sequence)).toEqual([1, 2, 3])
  })

  it('advances due dates by the interval', () => {
    const plan = splitInstalments({
      totalKobo: 90_000,
      count: 3,
      firstDueDate: '2025-02-01',
      intervalDays: 30,
    })
    expect(plan.map((p) => p.dueDate)).toEqual([
      '2025-02-01',
      '2025-03-03',
      '2025-04-02',
    ])
  })

  it('rejects invalid inputs', () => {
    expect(() =>
      splitInstalments({ totalKobo: 1000, count: 0, firstDueDate: '2025-01-01', intervalDays: 30 }),
    ).toThrow()
    expect(() =>
      splitInstalments({ totalKobo: 0, count: 3, firstDueDate: '2025-01-01', intervalDays: 30 }),
    ).toThrow()
  })
})

describe('allocatePaymentToInstalments', () => {
  const rows = [
    { id: 'i1', sequence: 1, amountKobo: 30_000, dueDate: '2025-01-01' },
    { id: 'i2', sequence: 2, amountKobo: 30_000, dueDate: '2025-02-01' },
    { id: 'i3', sequence: 3, amountKobo: 40_000, dueDate: '2025-03-01' },
  ]

  it('allocates oldest-first and marks statuses', () => {
    const out = allocatePaymentToInstalments(rows, 45_000)
    expect(out.find((o) => o.id === 'i1')).toMatchObject({
      amountPaid: 30_000,
      status: 'paid',
    })
    expect(out.find((o) => o.id === 'i2')).toMatchObject({
      amountPaid: 15_000,
      status: 'partial',
    })
    expect(out.find((o) => o.id === 'i3')).toMatchObject({
      amountPaid: 0,
      status: 'pending',
    })
  })

  it('pays everything when payment covers the full total', () => {
    const out = allocatePaymentToInstalments(rows, 100_000)
    expect(out.every((o) => o.status === 'paid')).toBe(true)
  })

  it('keeps totals bounded when overpaying', () => {
    const out = allocatePaymentToInstalments(rows, 1_000_000)
    expect(out.reduce((s, o) => s + o.amountPaid, 0)).toBe(100_000)
  })
})

describe('instalmentIsOverdue', () => {
  it('is overdue only when unpaid and due date is in the past', () => {
    const today = '2025-06-01'
    expect(
      instalmentIsOverdue(
        { dueDate: '2025-05-01', amountPaid: 0, amountKobo: 10_000 },
        today,
      ),
    ).toBe(true)
    expect(
      instalmentIsOverdue(
        { dueDate: '2025-06-01', amountPaid: 0, amountKobo: 10_000 },
        today,
      ),
    ).toBe(false) // due today, not overdue yet
    expect(
      instalmentIsOverdue(
        { dueDate: '2025-05-01', amountPaid: 10_000, amountKobo: 10_000 },
        today,
      ),
    ).toBe(false) // paid
  })
})

describe('shouldHoldReportCard', () => {
  it('never blocks staff', () => {
    expect(
      shouldHoldReportCard({
        enabled: true,
        isStaff: true,
        outstandingKobo: 999_999,
        minBalanceKobo: 0,
      }),
    ).toBe(false)
  })
  it('does nothing when the policy is disabled', () => {
    expect(
      shouldHoldReportCard({
        enabled: false,
        isStaff: false,
        outstandingKobo: 50_000,
        minBalanceKobo: 0,
      }),
    ).toBe(false)
  })
  it('holds when outstanding exceeds the threshold', () => {
    expect(
      shouldHoldReportCard({
        enabled: true,
        isStaff: false,
        outstandingKobo: 1,
        minBalanceKobo: 0,
      }),
    ).toBe(true)
    expect(
      shouldHoldReportCard({
        enabled: true,
        isStaff: false,
        outstandingKobo: 0,
        minBalanceKobo: 0,
      }),
    ).toBe(false)
  })
})
