/**
 * Pure fee-policy arithmetic (requirements §5.4 / §16.1 / §19 / §19.5).
 *
 * Everything here is integer-kobo exact and free of DB / plugin imports
 * so it can be unit-tested directly. The finance service wires these
 * helpers to D1 rows; the exams service uses {@link shouldHoldReportCard}
 * to decide whether a family may view a published report card.
 */
import { sumKobo } from './money'
import type {
  InstalmentStatus,
  StudentDiscountType,
} from '../types'

/** Percentage of a kobo amount, floored to a whole kobo (no fractional kobo). */
export function percentBasisOfKobo(
  amountKobo: number,
  basisPoints: number,
): number {
  if (basisPoints <= 0) return 0
  return Math.floor((amountKobo * basisPoints) / 10000)
}

/** Adds `days` to a YYYY-MM-DD date, returning YYYY-MM-DD (UTC). */
export function addDays(dateStr: string, days: number): string {
  const d = new Date(`${dateStr}T00:00:00Z`)
  if (!Number.isFinite(d.getTime())) {
    throw new Error(`Invalid date: ${dateStr}`)
  }
  d.setUTCDate(d.getUTCDate() + days)
  return d.toISOString().slice(0, 10)
}

// ---------------------------------------------------------------------------
// Discount aggregation (scholarships + automatic sibling discount)
// ---------------------------------------------------------------------------

/**
 * A discount grant as stored in `student_discounts`. Either a fixed kobo
 * amount or a percentage in basis points — never both.
 */
export interface DiscountGrant {
  id: string
  name: string
  type: StudentDiscountType
  amountKobo: number | null
  percentBasisPoints: number | null
}

/** One discount line to record against an invoice. */
export interface DiscountApplicationInput {
  studentDiscountId: string | null
  type: StudentDiscountType
  description: string
  amountKobo: number
}

export interface DiscountBreakdown {
  lines: DiscountApplicationInput[]
  /** Total discount (always <= subtotalKobo). */
  totalDiscountKobo: number
}

/**
 * Builds the discount lines for an invoice:
 *   1. Each active scholarship/staff/other grant (fixed or %).
 *   2. The automatic sibling discount (percent of subtotal) when the
 *      student has at least one sibling actively enrolled in the session
 *      and the school's sibling-percent setting is > 0.
 *
 * Lines are applied in order and the total is hard-capped at the
 * subtotal: if adding a line would overshoot, it is truncated to the
 * remaining room (and zeroed lines are dropped). This guarantees
 * `totalDiscountKobo <= subtotalKobo` with kobo-exact arithmetic.
 */
export function computeDiscountBreakdown(opts: {
  subtotalKobo: number
  grants: DiscountGrant[]
  siblingDiscountPercent: number
  hasSibling: boolean
}): DiscountBreakdown {
  const { subtotalKobo, grants, siblingDiscountPercent, hasSibling } = opts
  if (subtotalKobo <= 0) {
    return { lines: [], totalDiscountKobo: 0 }
  }

  const rawLines: DiscountApplicationInput[] = []
  for (const g of grants) {
    const amount =
      g.amountKobo != null
        ? g.amountKobo
        : percentBasisOfKobo(subtotalKobo, g.percentBasisPoints ?? 0)
    if (amount <= 0) continue
    rawLines.push({
      studentDiscountId: g.id,
      type: g.type,
      description: g.name,
      amountKobo: amount,
    })
  }

  if (hasSibling && siblingDiscountPercent > 0) {
    const basisPoints = Math.round(siblingDiscountPercent * 100)
    const amount = percentBasisOfKobo(subtotalKobo, basisPoints)
    if (amount > 0) {
      rawLines.push({
        studentDiscountId: null,
        type: 'sibling',
        description: `Sibling discount (${siblingDiscountPercent}%)`,
        amountKobo: amount,
      })
    }
  }

  const lines: DiscountApplicationInput[] = []
  let remaining = subtotalKobo
  for (const line of rawLines) {
    if (remaining <= 0) break
    const amount = Math.min(line.amountKobo, remaining)
    if (amount <= 0) continue
    lines.push({ ...line, amountKobo: amount })
    remaining -= amount
  }
  return { lines, totalDiscountKobo: sumKobo(...lines.map((l) => l.amountKobo)) }
}

// ---------------------------------------------------------------------------
// Instalment plans
// ---------------------------------------------------------------------------

export interface PlannedInstalment {
  sequence: number
  amountKobo: number
  dueDate: string
}

/**
 * Splits `totalKobo` into `count` equal-ish instalments, putting the
 * rounding remainder on the LAST instalment so the rows sum exactly to
 * the total. Due dates start at `firstDueDate` and advance by
 * `intervalDays`.
 */
export function splitInstalments(opts: {
  totalKobo: number
  count: number
  firstDueDate: string
  intervalDays: number
}): PlannedInstalment[] {
  const { totalKobo, count, firstDueDate, intervalDays } = opts
  if (count < 1) throw new Error('count must be at least 1')
  if (totalKobo <= 0) throw new Error('totalKobo must be positive')
  const base = Math.floor(totalKobo / count)
  const remainder = totalKobo - base * count
  const out: PlannedInstalment[] = []
  for (let i = 0; i < count; i++) {
    const isLast = i === count - 1
    out.push({
      sequence: i + 1,
      amountKobo: isLast ? base + remainder : base,
      dueDate: addDays(firstDueDate, i * intervalDays),
    })
  }
  return out
}

export interface InstalmentAllocationRow {
  id?: string
  sequence: number
  amountKobo: number
  dueDate: string
}

export interface AllocatedInstalment extends InstalmentAllocationRow {
  amountPaid: number
  status: InstalmentStatus
}

function statusFor(amountPaid: number, amountKobo: number): InstalmentStatus {
  if (amountPaid <= 0) return 'pending'
  if (amountPaid >= amountKobo) return 'paid'
  return 'partial'
}

/**
 * Re-allocates `totalPaidKobo` across instalments oldest-first
 * (by dueDate, then sequence), returning each row's `amountPaid` and
 * derived status. Pure — the caller persists the result.
 */
export function allocatePaymentToInstalments(
  instalments: InstalmentAllocationRow[],
  totalPaidKobo: number,
): AllocatedInstalment[] {
  const ordered = [...instalments].sort((a, b) => {
    if (a.dueDate !== b.dueDate) return a.dueDate < b.dueDate ? -1 : 1
    return a.sequence - b.sequence
  })
  let remaining = Math.max(0, totalPaidKobo)
  return ordered.map((row) => {
    const capacity = Math.max(0, row.amountKobo)
    const pay = Math.min(remaining, capacity)
    remaining -= pay
    return { ...row, amountPaid: pay, status: statusFor(pay, row.amountKobo) }
  })
}

/**
 * Whether an instalment is overdue as of `today` (YYYY-MM-DD): unpaid or
 * partially paid AND due date strictly before today.
 */
export function instalmentIsOverdue(
  row: { dueDate: string; amountPaid: number; amountKobo: number },
  today: string,
): boolean {
  if (row.amountPaid >= row.amountKobo) return false
  return row.dueDate < today
}

// ---------------------------------------------------------------------------
// Report-card hold policy (§19.5)
// ---------------------------------------------------------------------------

/**
 * Decides whether a non-staff viewer is blocked from a report card.
 * Staff (admins/teachers) are never blocked. When enabled, the card is
 * held once the student's outstanding balance for the session exceeds
 * the (optional) minimum threshold.
 */
export function shouldHoldReportCard(opts: {
  enabled: boolean
  isStaff: boolean
  outstandingKobo: number
  minBalanceKobo: number
}): boolean {
  if (!opts.enabled || opts.isStaff) return false
  return opts.outstandingKobo > opts.minBalanceKobo
}
