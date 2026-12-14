/**
 * Pure HR-contract lifecycle policy (requirements §6 / §17 / Phase 6).
 *
 * Kept separate from the database service so the transition rules are
 * unit-testable and shared by the API and acceptance matrix:
 *  - only a draft or rejected contract is editable;
 *  - a contract is activated only through approval;
 *  - an approved contract is never edited back into draft (terminate or
 *    expire instead), preserving the payroll audit trail.
 */
import type { StaffContractStatus } from '../../shared/types'

export const CONTRACT_TRANSITIONS: Record<
  StaffContractStatus,
  StaffContractStatus[]
> = {
  draft: ['pending_approval'],
  pending_approval: ['active', 'rejected'],
  rejected: ['draft', 'pending_approval'],
  active: ['terminated', 'expired'],
  terminated: [],
  expired: ['terminated'],
}

export function canTransitionContract(
  from: StaffContractStatus,
  to: StaffContractStatus,
): boolean {
  return CONTRACT_TRANSITIONS[from].includes(to)
}

/** Drafts and rejected contracts may be corrected before resubmission. */
export function canEditContract(status: StaffContractStatus): boolean {
  return status === 'draft' || status === 'rejected'
}

/** True when a fixed-term contract has passed its end date. */
export function hasContractExpired(
  endDate: string | null,
  today: string,
): boolean {
  return !!endDate && endDate < today
}

/**
 * The status payroll should read today: an active contract whose end
 * date has passed is effectively expired even before a sweep updates it.
 */
export function effectiveContractStatus(
  status: StaffContractStatus,
  endDate: string | null,
  today: string,
): StaffContractStatus {
  if (status === 'active' && hasContractExpired(endDate, today)) {
    return 'expired'
  }
  return status
}

/**
 * Separation of duties: the person who drafted a contract must not be
 * the one who approves it. Admins are intentionally not exempt — the
 * owner/admin approval path is the control being protected.
 */
export function isSelfApproval(
  createdById: string | null,
  approverId: string,
): boolean {
  return !!createdById && createdById === approverId
}
