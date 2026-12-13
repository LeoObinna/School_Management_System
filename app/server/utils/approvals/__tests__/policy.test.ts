import { describe, expect, it } from 'vitest'
import {
  evaluateApprovalDecision,
  payloadMatches,
  type ApprovalRequestState,
  type ApprovalStepState,
} from '../policy'

const request: ApprovalRequestState = {
  id: 'req-1',
  status: 'pending',
  requestedBy: 'maker-1',
}

const steps: ApprovalStepState[] = [
  {
    id: 'step-1',
    sequence: 1,
    requiredRoleSlug: 'head_of_department',
    status: 'pending',
  },
  {
    id: 'step-2',
    sequence: 2,
    requiredRoleSlug: 'exam_officer',
    status: 'pending',
  },
]

describe('evaluateApprovalDecision', () => {
  it('approves the first step and keeps the request pending', () => {
    const outcome = evaluateApprovalDecision(request, steps, {
      actorUserId: 'hod-1',
      actorRoleSlugs: ['head_of_department'],
      decision: 'approve',
    })
    expect(outcome).toMatchObject({
      ok: true,
      stepId: 'step-1',
      stepStatus: 'approved',
      requestStatus: 'pending',
    })
  })

  it('approves the final step and closes the request', () => {
    const partly: ApprovalStepState[] = [
      { ...steps[0]!, status: 'approved' },
      steps[1]!,
    ]
    const outcome = evaluateApprovalDecision(request, partly, {
      actorUserId: 'officer-1',
      actorRoleSlugs: ['exam_officer'],
      decision: 'approve',
    })
    expect(outcome).toMatchObject({
      ok: true,
      stepId: 'step-2',
      requestStatus: 'approved',
    })
  })

  it('rejects self-approval even with the right role', () => {
    const outcome = evaluateApprovalDecision(request, steps, {
      actorUserId: 'maker-1',
      actorRoleSlugs: ['head_of_department', 'exam_officer'],
      decision: 'approve',
    })
    expect(outcome).toMatchObject({ ok: false, code: 'self_approval' })
  })

  it('rejects an actor without the current step role', () => {
    const outcome = evaluateApprovalDecision(request, steps, {
      actorUserId: 'officer-1',
      actorRoleSlugs: ['exam_officer'],
      decision: 'approve',
    })
    expect(outcome).toMatchObject({ ok: false, code: 'wrong_role' })
  })

  it('does not let a later step run before an earlier one', () => {
    const outOfOrder: ApprovalStepState[] = [
      { ...steps[0]!, status: 'approved' },
      steps[1]!,
    ]
    // An HoD may not decide the officer step.
    const outcome = evaluateApprovalDecision(request, outOfOrder, {
      actorUserId: 'hod-2',
      actorRoleSlugs: ['head_of_department'],
      decision: 'approve',
    })
    expect(outcome).toMatchObject({ ok: false, code: 'wrong_role' })
  })

  it('rejects the request and skips remaining steps', () => {
    const outcome = evaluateApprovalDecision(request, steps, {
      actorUserId: 'hod-1',
      actorRoleSlugs: ['head_of_department'],
      decision: 'reject',
    })
    expect(outcome).toMatchObject({
      ok: true,
      stepStatus: 'rejected',
      requestStatus: 'rejected',
      skippedStepIds: ['step-2'],
    })
  })

  it('refuses to decide an already completed request', () => {
    const outcome = evaluateApprovalDecision(
      { ...request, status: 'approved' },
      steps,
      {
        actorUserId: 'hod-1',
        actorRoleSlugs: ['head_of_department'],
        decision: 'approve',
      },
    )
    expect(outcome).toMatchObject({ ok: false, code: 'not_pending' })
  })

  it('refuses when no step is pending', () => {
    const outcome = evaluateApprovalDecision(
      request,
      steps.map((step) => ({ ...step, status: 'approved' as const })),
      {
        actorUserId: 'hod-1',
        actorRoleSlugs: ['head_of_department'],
        decision: 'approve',
      },
    )
    expect(outcome).toMatchObject({ ok: false, code: 'no_steps' })
  })

  it('lets an admin act as universal approver but never on their own request', () => {
    const adminApproves = evaluateApprovalDecision(request, steps, {
      actorUserId: 'admin-1',
      actorRoleSlugs: ['admin'],
      decision: 'approve',
    })
    expect(adminApproves).toMatchObject({
      ok: true,
      stepStatus: 'approved',
      requestStatus: 'pending',
    })

    const adminSelf = evaluateApprovalDecision(
      { ...request, requestedBy: 'admin-1' },
      steps,
      {
        actorUserId: 'admin-1',
        actorRoleSlugs: ['admin'],
        decision: 'approve',
      },
    )
    expect(adminSelf).toMatchObject({ ok: false, code: 'self_approval' })
  })
})

describe('payloadMatches', () => {
  it('detects a changed payload hash', () => {
    expect(payloadMatches('abc', 'abc')).toBe(true)
    expect(payloadMatches('abc', 'def')).toBe(false)
  })
})
