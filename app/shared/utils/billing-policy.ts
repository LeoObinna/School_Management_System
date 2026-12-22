/**
 * Termly billing rules (Phase 3, unified bill in 3b). Pure functions,
 * shared by the server and the tests.
 *
 * - The bill's rows are the school's fee heads, grouped Termly / Annual /
 *   One-off / Others. Each head's section decides when it is charged:
 *   termly every term, annual on the first bill of the session, one-off
 *   once ever for new pupils, others (services) each term a pupil is
 *   signed up.
 * - Structure-priced heads take their amount from the class fee
 *   structures; option-priced heads from the pupil's chosen option
 *   (uniform size, transport route, hours of care).
 * - Discounts are worked out on discountable heads only (tuition).
 * - Unpaid balances stay on their original invoices; a bill shows them as
 *   brought forward.
 * - A family payment is split across the family's open invoices, oldest
 *   first, never more than each invoice can still take.
 */

export interface BillingStructure {
  id: string
  classId: string | null
  termId: string | null
  isActive: boolean
  approvalStatus: string
}

/** Pure: does this structure charge pupils in `classId` during `termId`? */
export function structureApplies(
  structure: BillingStructure,
  classId: string,
  termId: string,
): boolean {
  return (
    structure.isActive &&
    structure.approvalStatus === 'approved' &&
    (structure.classId === null || structure.classId === classId) &&
    (structure.termId === null || structure.termId === termId)
  )
}

export type FeeHeadSection = 'termly' | 'annual' | 'one_off' | 'other'
export type FeeHeadPricing = 'structure' | 'option'

export const FEE_HEAD_SECTION_ORDER: readonly FeeHeadSection[] = ['termly', 'annual', 'one_off', 'other']
export const FEE_HEAD_SECTION_LABELS: Record<FeeHeadSection, string> = {
  termly: 'Termly payment',
  annual: 'Annual payment',
  one_off: 'One-off payment',
  other: 'Others',
}

/** A row of the school's unified bill. */
export interface BillingHead {
  id: string
  name: string
  section: FeeHeadSection
  sortOrder: number
  discountable: boolean
  pricing: FeeHeadPricing
  defaultQuantity: number
  isActive: boolean
  /** Option-priced heads: false when no option is priced yet (no warning). */
  hasOptions?: boolean
}

export interface BillingFeeItem {
  id: string
  feeStructureId: string
  name: string
  amount: number
  isOptional: boolean
  feeHeadId?: string | null
}

/** A pupil's chosen size or service for an option-priced head. */
export interface PupilSelection {
  feeHeadId: string
  optionLabel: string
  unitAmount: number
  quantity: number
  /** False when the option was retired: nothing is billed from it. */
  optionActive: boolean
}

/** Heads already charged to the pupil (live invoices, drafts included). */
export interface PupilHeadHistory {
  ever: ReadonlySet<string>
  thisSession: ReadonlySet<string>
  thisTerm: ReadonlySet<string>
}

export interface BillLine {
  feeItemId?: string
  feeHeadId: string | null
  description: string
  quantity: number
  unitAmount: number
}

/** Pupils admitted as anything but "returning" are new for one-off items. */
export function isNewPupil(entryType: string | null | undefined): boolean {
  return entryType !== 'returning'
}

/**
 * Pure: is a head due for this pupil in this term, going by its section?
 *   termly  → once per term
 *   annual  → once per session (first bill of the session)
 *   one_off → once ever, and only for new pupils
 *   other   → once per term (services; a selection is also required)
 */
export function headIsDue(
  head: Pick<BillingHead, 'id' | 'section'>,
  history: PupilHeadHistory,
  newPupil: boolean,
): boolean {
  switch (head.section) {
    case 'termly':
    case 'other':
      return !history.thisTerm.has(head.id)
    case 'annual':
      return !history.thisSession.has(head.id)
    case 'one_off':
      return newPupil && !history.ever.has(head.id)
  }
}

function lineOrder(heads: ReadonlyMap<string, BillingHead>) {
  return (a: BillLine, b: BillLine) => {
    const ha = a.feeHeadId ? heads.get(a.feeHeadId) : undefined
    const hb = b.feeHeadId ? heads.get(b.feeHeadId) : undefined
    if (!ha || !hb) return ha ? -1 : hb ? 1 : 0
    return (
      FEE_HEAD_SECTION_ORDER.indexOf(ha.section) - FEE_HEAD_SECTION_ORDER.indexOf(hb.section) ||
      ha.sortOrder - hb.sortOrder
    )
  }
}

export interface PupilBillInput {
  heads: readonly BillingHead[]
  structures: readonly BillingStructure[]
  items: readonly BillingFeeItem[]
  classId: string
  termId: string
  newPupil: boolean
  selections: readonly PupilSelection[]
  history: PupilHeadHistory
  /**
   * term: the term bill (structure items plus due sizes and services).
   * extras: only option-priced heads (a size or service recorded after
   * the term bill went out).
   */
  mode: 'term' | 'extras'
}

export interface PupilBill {
  lines: BillLine[]
  warnings: string[]
}

/**
 * Pure: one pupil's bill for a term, following the unified bill's rules.
 * Structure items without a head are legacy lines and are charged as
 * before (every term the structure applies).
 */
export function pupilTermBill(input: PupilBillInput): PupilBill {
  const heads = new Map(input.heads.filter((h) => h.isActive).map((h) => [h.id, h]))
  const lines: BillLine[] = []
  const warnings: string[] = []

  if (input.mode === 'term') {
    const applicable = new Set(
      input.structures
        .filter((s) => structureApplies(s, input.classId, input.termId))
        .map((s) => s.id),
    )
    for (const item of input.items) {
      if (!applicable.has(item.feeStructureId) || item.isOptional) continue
      const head = item.feeHeadId ? heads.get(item.feeHeadId) : undefined
      if (item.feeHeadId && !head) continue // retired head: not billed
      if (head && head.pricing === 'option') continue // priced by the pupil's option
      if (head && !headIsDue(head, input.history, input.newPupil)) continue
      lines.push({
        feeItemId: item.id,
        feeHeadId: head?.id ?? null,
        description: item.name,
        quantity: 1,
        unitAmount: item.amount,
      })
    }
  }

  const selected = new Map(input.selections.map((s) => [s.feeHeadId, s]))
  for (const head of heads.values()) {
    if (head.pricing !== 'option') continue
    if (!headIsDue(head, input.history, input.newPupil)) continue
    const choice = selected.get(head.id)
    if (choice && choice.optionActive) {
      lines.push({
        feeHeadId: head.id,
        description: `${head.name} (${choice.optionLabel})`,
        quantity: choice.quantity,
        unitAmount: choice.unitAmount,
      })
    } else if (head.section === 'one_off' && head.hasOptions !== false) {
      warnings.push(`${head.name}: size not recorded, so it was left off.`)
    }
  }

  lines.sort(lineOrder(heads))
  return { lines, warnings }
}

/**
 * Pure: the part of a bill that sibling discounts and scholarships are
 * worked out on. With no head on any line (older or hand-made invoices)
 * the whole subtotal counts, as before.
 */
export function discountableBase(
  lines: readonly { feeHeadId?: string | null; unitAmount: number; quantity: number }[],
  discountableHeadIds: ReadonlySet<string>,
): number {
  if (!lines.some((l) => l.feeHeadId)) return linesTotal(lines)
  return linesTotal(lines.filter((l) => l.feeHeadId && discountableHeadIds.has(l.feeHeadId)))
}

// ---------------------------------------------------------------------------
// The one-sheet family bill (rows = heads, columns = children)
// ---------------------------------------------------------------------------

export interface GridLine {
  feeHeadId: string | null
  description: string
  lineTotal: number
}

export interface BillGridRow {
  key: string
  label: string
  /** Kobo per child, keyed by student id (missing = nothing charged). */
  amounts: Record<string, number>
  totalKobo: number
}

export interface BillGridSection {
  section: FeeHeadSection
  label: string
  rows: BillGridRow[]
}

/**
 * Pure: lays out this term's lines for each child on the bill's fixed
 * rows. Rows nobody is charged for are left out; lines without a head
 * go under Others by their description.
 */
export function buildBillGrid(
  heads: readonly Pick<BillingHead, 'id' | 'name' | 'section' | 'sortOrder'>[],
  children: readonly { studentId: string; lines: readonly GridLine[] }[],
): BillGridSection[] {
  type Row = BillGridRow & { section: FeeHeadSection; order: number }
  const rows = new Map<string, Row>()
  const headById = new Map(heads.map((h) => [h.id, h]))
  let extraOrder = 10_000
  for (const child of children) {
    for (const line of child.lines) {
      const head = line.feeHeadId ? headById.get(line.feeHeadId) : undefined
      const key = head ? `head:${head.id}` : `desc:${line.description.trim().toLowerCase()}`
      let row = rows.get(key)
      if (!row) {
        row = {
          key,
          label: head ? head.name : line.description.trim(),
          amounts: {},
          totalKobo: 0,
          section: head ? head.section : 'other',
          order: head ? head.sortOrder : extraOrder++,
        }
        rows.set(key, row)
      }
      row.amounts[child.studentId] = (row.amounts[child.studentId] ?? 0) + line.lineTotal
      row.totalKobo += line.lineTotal
    }
  }
  return FEE_HEAD_SECTION_ORDER.map((section) => ({
    section,
    label: FEE_HEAD_SECTION_LABELS[section],
    rows: [...rows.values()]
      .filter((r) => r.section === section && r.totalKobo !== 0)
      .sort((a, b) => a.order - b.order)
      .map(({ key, label, amounts, totalKobo }) => ({ key, label, amounts, totalKobo })),
  })).filter((s) => s.rows.length > 0)
}

export function linesTotal(lines: readonly { unitAmount: number; quantity: number }[]): number {
  return lines.reduce((sum, line) => sum + line.unitAmount * line.quantity, 0)
}

export interface OpenInvoice {
  id: string
  issueDate: string
  createdAt: string
  /** Balance still payable after pending (unverified) payments. */
  availableKobo: number
}

export interface Allocation {
  invoiceId: string
  amountKobo: number
}

export class AllocationError extends Error {}

/**
 * Pure: split `amountKobo` across open invoices, oldest first. Refuses an
 * amount larger than everything still owed (no credit balances yet).
 */
export function allocateOldestFirst(
  invoices: readonly OpenInvoice[],
  amountKobo: number,
): Allocation[] {
  if (!Number.isInteger(amountKobo) || amountKobo <= 0) {
    throw new AllocationError('The amount must be a positive whole number of kobo.')
  }
  const ordered = [...invoices]
    .filter((invoice) => invoice.availableKobo > 0)
    .sort(
      (a, b) =>
        a.issueDate.localeCompare(b.issueDate) || a.createdAt.localeCompare(b.createdAt),
    )
  const owed = ordered.reduce((sum, invoice) => sum + invoice.availableKobo, 0)
  if (amountKobo > owed) {
    throw new AllocationError(
      owed === 0
        ? 'This family has nothing left to pay.'
        : `The amount is more than the family owes (${owed} kobo).`,
    )
  }
  const allocations: Allocation[] = []
  let remaining = amountKobo
  for (const invoice of ordered) {
    if (remaining === 0) break
    const take = Math.min(remaining, invoice.availableKobo)
    allocations.push({ invoiceId: invoice.id, amountKobo: take })
    remaining -= take
  }
  return allocations
}

/** Statuses that make an invoice part of what a family owes or has paid. */
export const BILLED_STATUSES = ['issued', 'partially_paid', 'paid', 'overdue'] as const
export const OPEN_STATUSES = ['issued', 'partially_paid', 'overdue'] as const
