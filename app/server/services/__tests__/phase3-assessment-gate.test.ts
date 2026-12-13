/**
 * Phase 3 acceptance gate — complete assessment flow.
 *
 * Chains the tested policy pieces the services compose: score
 * aggregation → class position → result publication transitions →
 * shared approval (maker != checker, HoD then Exam Officer) → published
 * report-card visibility for families.
 */
import { describe, expect, it } from 'vitest'
import {
  evaluateApprovalDecision,
  type ApprovalRequestState,
  type ApprovalStepState,
} from '../../utils/approvals/policy'
import {
  percentageFromScoreLines,
  positionFor,
} from '../../../shared/utils/gradebook'
import { canTransitionResult } from '../../../shared/utils/result-flow'
import { canFamilyReadReportCardVersion } from '../../../shared/utils/report-card-policies'

function request(requestedBy: string): ApprovalRequestState {
  return { id: 'req-1', status: 'pending', requestedBy }
}

function steps(...roles: string[]): ApprovalStepState[] {
  return roles.map((role, index) => ({
    id: `step-${index + 1}`,
    sequence: index + 1,
    requiredRoleSlug: role,
    status: 'pending',
  }))
}

describe('complete assessment flow', () => {
  it('derives totals, averages, grades-position and publishes only after approval', () => {
    // 1. Marks are entered as fixed-point lines per student.
    const scores = [
      { id: 'student-a', lines: [{ score: 8500, maxScore: 10000 }] },
      { id: 'student-b', lines: [{ score: 7200, maxScore: 10000 }] },
      { id: 'student-c', lines: [{ score: 9100, maxScore: 10000 }] },
    ]
    const percentages = scores.map((student) => ({
      id: student.id,
      percentage: percentageFromScoreLines(student.lines),
    }))
    expect(percentages.map((entry) => entry.percentage)).toEqual([85, 72, 91])

    // 2. Positions are competition-ranked, not hand-entered.
    expect(positionFor(percentages, 'student-a')).toEqual({
      position: 2,
      outOf: 3,
    })

    // 3. The publication moves one status at a time.
    expect(canTransitionResult('draft', 'submitted')).toBe(true)
    expect(canTransitionResult('submitted', 'approved')).toBe(true)
    expect(canTransitionResult('approved', 'published')).toBe(true)
    expect(canTransitionResult('draft', 'published')).toBe(false)

    // 4. A teacher submits; Principal approval cannot be self-approved.
    const publicationSteps = steps('admin')
    const selfApproval = evaluateApprovalDecision(
      request('admin-1'),
      publicationSteps,
      {
        actorUserId: 'admin-1',
        actorRoleSlugs: ['admin'],
        decision: 'approve',
      },
    )
    expect(selfApproval).toMatchObject({ ok: false, code: 'self_approval' })

    const approved = evaluateApprovalDecision(
      request('teacher-1'),
      publicationSteps,
      {
        actorUserId: 'admin-2',
        actorRoleSlugs: ['admin'],
        decision: 'approve',
      },
    )
    expect(approved).toMatchObject({
      ok: true,
      requestStatus: 'approved',
    })

    // The Exam Officer owns result approval; the Principal (admin) is a
    // universal approver for the same step.
    const officerStep = steps('exam_officer')
    const officerApproves = evaluateApprovalDecision(
      request('teacher-1'),
      officerStep,
      {
        actorUserId: 'officer-1',
        actorRoleSlugs: ['exam_officer'],
        decision: 'approve',
      },
    )
    expect(officerApproves).toMatchObject({ ok: true, requestStatus: 'approved' })
    const principalOverride = evaluateApprovalDecision(
      request('teacher-1'),
      officerStep,
      {
        actorUserId: 'admin-1',
        actorRoleSlugs: ['admin'],
        decision: 'approve',
      },
    )
    expect(principalOverride).toMatchObject({
      ok: true,
      requestStatus: 'approved',
    })

    // 5. Only the published version is visible to the family.
    expect(
      canFamilyReadReportCardVersion(
        { status: 'published', archivedAt: null },
        true,
      ),
    ).toBe(true)
    expect(
      canFamilyReadReportCardVersion(
        { status: 'approved', archivedAt: null },
        true,
      ),
    ).toBe(false)
  })

  it('requires the exam paper to pass HoD then Exam Officer', () => {
    const paperSteps = steps('head_of_department', 'exam_officer')

    const teacherAttempt = evaluateApprovalDecision(
      request('teacher-1'),
      paperSteps,
      {
        actorUserId: 'teacher-2',
        actorRoleSlugs: ['teacher'],
        decision: 'approve',
      },
    )
    expect(teacherAttempt).toMatchObject({ ok: false, code: 'wrong_role' })

    const hod = evaluateApprovalDecision(
      request('teacher-1'),
      paperSteps,
      {
        actorUserId: 'hod-1',
        actorRoleSlugs: ['head_of_department'],
        decision: 'approve',
      },
    )
    expect(hod).toMatchObject({ ok: true, requestStatus: 'pending' })

    const examOfficer = evaluateApprovalDecision(
      request('teacher-1'),
      [
        { ...paperSteps[0]!, status: 'approved' },
        paperSteps[1]!,
      ],
      {
        actorUserId: 'officer-1',
        actorRoleSlugs: ['exam_officer'],
        decision: 'approve',
      },
    )
    expect(examOfficer).toMatchObject({
      ok: true,
      requestStatus: 'approved',
    })
  })

  it('closes a rejected paper and skips later steps', () => {
    const paperSteps = steps('head_of_department', 'exam_officer')
    const rejection = evaluateApprovalDecision(
      request('teacher-1'),
      paperSteps,
      {
        actorUserId: 'hod-1',
        actorRoleSlugs: ['head_of_department'],
        decision: 'reject',
      },
    )
    expect(rejection).toMatchObject({
      ok: true,
      requestStatus: 'rejected',
      skippedStepIds: ['step-2'],
    })
  })
})
