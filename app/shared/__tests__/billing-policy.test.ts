import { describe, expect, it } from 'vitest'
import {
  AllocationError,
  allocateOldestFirst,
  buildBillGrid,
  discountableBase,
  isNewPupil,
  linesTotal,
  pupilTermBill,
  structureApplies,
  type BillingFeeItem,
  type BillingHead,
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

const NONE = { ever: new Set<string>(), thisSession: new Set<string>(), thisTerm: new Set<string>() }
const head = (
  id: string,
  section: BillingHead['section'],
  extra: Partial<BillingHead> = {},
): BillingHead => ({
  id,
  name: id,
  section,
  sortOrder: 0,
  discountable: false,
  pricing: 'structure',
  defaultQuantity: 1,
  isActive: true,
  ...extra,
})

describe('pupilTermBill', () => {
  const heads: BillingHead[] = [
    head('tuition', 'termly', { sortOrder: 10, discountable: true }),
    head('pta', 'termly', { sortOrder: 50 }),
    head('dev', 'annual', { sortOrder: 10 }),
    head('form', 'one_off', { sortOrder: 10 }),
    head('uniform', 'one_off', { sortOrder: 30, pricing: 'option', defaultQuantity: 2 }),
    head('bus', 'other', { sortOrder: 10, pricing: 'option' }),
    head('retired', 'termly', { isActive: false }),
  ]
  const structures: BillingStructure[] = [
    { ...base, id: 'p1', classId: 'p1' },
    { ...base, id: 'all' },
    { ...base, id: 'first-only', termId: 't1' },
  ]
  const items: BillingFeeItem[] = [
    { id: 'i-tuition', feeStructureId: 'p1', name: 'Tuition', amount: 5_000_000, isOptional: false, feeHeadId: 'tuition' },
    { id: 'i-lunch', feeStructureId: 'p1', name: 'Lunch', amount: 100, isOptional: true, feeHeadId: null },
    { id: 'i-pta', feeStructureId: 'all', name: 'PTA Levy', amount: 200_000, isOptional: false, feeHeadId: 'pta' },
    { id: 'i-dev', feeStructureId: 'all', name: 'Development levy', amount: 1_000_000, isOptional: false, feeHeadId: 'dev' },
    { id: 'i-form', feeStructureId: 'all', name: 'Form', amount: 500_000, isOptional: false, feeHeadId: 'form' },
    { id: 'i-old', feeStructureId: 'first-only', name: 'Books', amount: 300_000, isOptional: false, feeHeadId: null },
    { id: 'i-retired', feeStructureId: 'all', name: 'Old levy', amount: 1, isOptional: false, feeHeadId: 'retired' },
    { id: 'i-uniform-structure', feeStructureId: 'all', name: 'Uniform', amount: 1, isOptional: false, feeHeadId: 'uniform' },
  ]
  const uniform = { feeHeadId: 'uniform', optionLabel: 'Size 4', unitAmount: 800_000, quantity: 2, optionActive: true }
  const bus = { feeHeadId: 'bus', optionLabel: 'Route A, Zone 2', unitAmount: 3_000_000, quantity: 1, optionActive: true }
  const bill = (over: Partial<Parameters<typeof pupilTermBill>[0]> = {}) =>
    pupilTermBill({
      heads, structures, items, classId: 'p1', termId: 't1', newPupil: true,
      selections: [uniform, bus], history: NONE, mode: 'term', ...over,
    })

  it('bills a new pupil everything due, in bill order, with legacy lines last', () => {
    const { lines, warnings } = bill()
    expect(lines.map((l) => l.description)).toEqual([
      'Tuition', 'PTA Levy', 'Development levy', 'Form',
      'uniform (Size 4)', 'bus (Route A, Zone 2)', 'Books',
    ])
    expect(lines.find((l) => l.feeHeadId === 'uniform')).toMatchObject({ quantity: 2, unitAmount: 800_000 })
    expect(warnings).toEqual([])
  })

  it('leaves one-off items off for returning pupils, and annual items once charged this session', () => {
    const { lines } = bill({
      termId: 't2',
      newPupil: false,
      history: { ever: new Set(['dev']), thisSession: new Set(['dev']), thisTerm: new Set() },
    })
    expect(lines.map((l) => l.feeHeadId)).toEqual(['tuition', 'pta', 'bus'])
  })

  it('charges annual items to a pupil who joins mid-session', () => {
    const { lines } = bill({ termId: 't2', newPupil: true, history: NONE })
    expect(lines.map((l) => l.feeHeadId)).toContain('dev')
  })

  it('never charges a one-off item twice', () => {
    const history = { ever: new Set(['form', 'uniform']), thisSession: new Set<string>(), thisTerm: new Set<string>() }
    const ids = bill({ history }).lines.map((l) => l.feeHeadId)
    expect(ids).not.toContain('form')
    expect(ids).not.toContain('uniform')
  })

  it('warns instead of guessing when a new pupil has no size recorded', () => {
    const { lines, warnings } = bill({ selections: [] })
    expect(lines.map((l) => l.feeHeadId)).not.toContain('uniform')
    expect(lines.map((l) => l.feeHeadId)).not.toContain('bus')
    expect(warnings).toEqual(['uniform: size not recorded, so it was left off.'])
  })

  it('does not warn about a size row that has no prices yet', () => {
    const unpriced = heads.map((h) => (h.id === 'uniform' ? { ...h, hasOptions: false } : h))
    expect(bill({ heads: unpriced, selections: [] }).warnings).toEqual([])
  })

  it('does not bill a retired option', () => {
    const { lines } = bill({ selections: [{ ...bus, optionActive: false }, uniform] })
    expect(lines.map((l) => l.feeHeadId)).not.toContain('bus')
  })

  it('extras mode bills only sizes and services still due', () => {
    const history = { ever: new Set<string>(), thisSession: new Set<string>(), thisTerm: new Set(['bus']) }
    const { lines } = bill({ mode: 'extras', history })
    expect(lines.map((l) => l.feeHeadId)).toEqual(['uniform'])
  })
})

describe('isNewPupil', () => {
  it('treats everyone but returning pupils as new', () => {
    expect(isNewPupil('new')).toBe(true)
    expect(isNewPupil('transfer_in')).toBe(true)
    expect(isNewPupil('returning')).toBe(false)
  })
})

describe('discountableBase', () => {
  it('counts only discountable heads (tuition)', () => {
    const lines = [
      { feeHeadId: 'tuition', unitAmount: 5_000_000, quantity: 1 },
      { feeHeadId: 'pta', unitAmount: 200_000, quantity: 1 },
      { feeHeadId: null, unitAmount: 300_000, quantity: 1 },
    ]
    expect(discountableBase(lines, new Set(['tuition']))).toBe(5_000_000)
  })

  it('falls back to the whole subtotal for invoices without heads', () => {
    expect(discountableBase([{ unitAmount: 100, quantity: 3 }], new Set())).toBe(300)
    expect(linesTotal([{ unitAmount: 100, quantity: 3 }])).toBe(300)
  })
})

describe('buildBillGrid', () => {
  const heads = [
    { id: 'tuition', name: 'Tuition', section: 'termly' as const, sortOrder: 10 },
    { id: 'pta', name: 'PTA Levy', section: 'termly' as const, sortOrder: 50 },
    { id: 'dev', name: 'Development levy', section: 'annual' as const, sortOrder: 10 },
    { id: 'party', name: 'Party', section: 'annual' as const, sortOrder: 30 },
  ]

  it('puts each child in a column on the fixed rows and hides empty rows', () => {
    const grid = buildBillGrid(heads, [
      { studentId: 'a', lines: [
        { feeHeadId: 'pta', description: 'PTA', lineTotal: 200 },
        { feeHeadId: 'tuition', description: 'Tuition', lineTotal: 5000 },
        { feeHeadId: 'dev', description: 'Dev', lineTotal: 1000 },
      ] },
      { studentId: 'b', lines: [
        { feeHeadId: 'tuition', description: 'Tuition', lineTotal: 6000 },
        { feeHeadId: null, description: 'Old balance', lineTotal: 700 },
      ] },
    ])
    expect(grid.map((s) => s.section)).toEqual(['termly', 'annual', 'other'])
    expect(grid[0]!.rows.map((r) => r.label)).toEqual(['Tuition', 'PTA Levy'])
    expect(grid[0]!.rows[0]).toMatchObject({ amounts: { a: 5000, b: 6000 }, totalKobo: 11000 })
    expect(grid[1]!.rows.map((r) => r.label)).toEqual(['Development levy'])
    expect(grid[2]!.rows[0]).toMatchObject({ label: 'Old balance', amounts: { b: 700 } })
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
