/**
 * Pure approval policy (Phase 27).
 *
 * Kept free of database imports so the separation-of-duties rules are
 * unit-tested directly. The service layer persists the decisions this
 * module authorises.
 */

export type ApprovalDecision = 'approve' | 'reject'
export type ApprovalRequestStatus =
  | 'pending'
  | 'approved'
  | 'rejected'
  | 'cancelled'
export type ApprovalStepStatus =
  | 'pending'
  | 'approved'
  | 'rejected'
  | 'skipped'

export interface ApprovalStepState {
  id: string
  sequence: number
  requiredRoleSlug: string
  status: ApprovalStepStatus
}

export interface ApprovalRequestState {
  id: string
  status: ApprovalRequestStatus
  requestedBy: string
}

export interface DecisionInput {
  actorUserId: string
  actorRoleSlugs: readonly string[]
  decision: ApprovalDecision
}

export type DecisionOutcome =
  | {
      ok: true
      stepId: string
      stepStatus: ApprovalStepStatus
      requestStatus: ApprovalRequestStatus
      /** Pending steps that become skipped after a rejection. */
      skippedStepIds: string[]
    }
  | { ok: false; code: 'not_pending' | 'no_steps' | 'self_approval' | 'wrong_role'; message: string }

/**
 * Authorises a decision on the first pending step.
 *
 * - The request must still be pending.
 * - The actor must not be the requester (maker-checker).
 * - The actor must hold the role required by the current step.
 * - Rejecting closes the request and skips all later steps.
 */
export function evaluateApprovalDecision(
  request: ApprovalRequestState,
  steps: readonly ApprovalStepState[],
  input: DecisionInput,
): DecisionOutcome {
  if (request.status !== 'pending') {
    return {
      ok: false,
      code: 'not_pending',
      message: 'This request has already been decided.',
    }
  }
  const ordered = [...steps].sort((a, b) => a.sequence - b.sequence)
  const current = ordered.find((step) => step.status === 'pending')
  if (!current) {
    return {
      ok: false,
      code: 'no_steps',
      message: 'This request has no pending approval step.',
    }
  }
  if (input.actorUserId === request.requestedBy) {
    return {
      ok: false,
      code: 'self_approval',
      message: 'The requester cannot approve their own request.',
    }
  }
  // The Principal (admin) and technical super admin may act as a
  // universal approver, including the second step of an exam paper
  // (the specification explicitly permits Principal there). They still
  // cannot approve their own request.
  const universalApprovers = ['super_admin', 'admin']
  const holdsStepRole =
    input.actorRoleSlugs.includes(current.requiredRoleSlug) ||
    input.actorRoleSlugs.some((role) => universalApprovers.includes(role))
  if (!holdsStepRole) {
    return {
      ok: false,
      code: 'wrong_role',
      message: `This step requires the ${current.requiredRoleSlug} role.`,
    }
  }

  const remaining = ordered.filter(
    (step) => step.status === 'pending' && step.sequence > current.sequence,
  )

  if (input.decision === 'reject') {
    return {
      ok: true,
      stepId: current.id,
      stepStatus: 'rejected',
      requestStatus: 'rejected',
      skippedStepIds: remaining.map((step) => step.id),
    }
  }

  return {
    ok: true,
    stepId: current.id,
    stepStatus: 'approved',
    requestStatus: remaining.length === 0 ? 'approved' : 'pending',
    skippedStepIds: [],
  }
}

/** True when the stored proposal hash matches the current payload hash. */
export function payloadMatches(
  storedHash: string,
  currentHash: string,
): boolean {
  return storedHash === currentHash
}
