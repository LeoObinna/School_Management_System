/**
 * Termly billing rules (Phase 3). Pure functions, shared by the server
 * and the tests.
 *
 * - Term fees come from every active, owner-approved fee structure for
 *   the session that fits the pupil's class (or all classes) and the term
 *   (or every term). Optional items are left off.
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

export interface BillingFeeItem {
  id: string
  feeStructureId: string
  name: string
  amount: number
  isOptional: boolean
}

export interface BillLine {
  feeItemId: string
  description: string
  quantity: number
  unitAmount: number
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

/** Pure: the term-fee lines for one pupil in one class and term. */
export function termBillLines(
  structures: readonly BillingStructure[],
  items: readonly BillingFeeItem[],
  classId: string,
  termId: string,
): BillLine[] {
  const applicable = new Set(
    structures.filter((s) => structureApplies(s, classId, termId)).map((s) => s.id),
  )
  return items
    .filter((item) => applicable.has(item.feeStructureId) && !item.isOptional)
    .map((item) => ({
      feeItemId: item.id,
      description: item.name,
      quantity: 1,
      unitAmount: item.amount,
    }))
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
