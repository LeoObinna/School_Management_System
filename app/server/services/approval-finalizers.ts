/**
 * Domain finalisers for the shared approval trail (Phase 3).
 *
 * `decideApproval` persists the decision, then calls this module so the
 * owning record moves with it: exam paper moderation/release, result
 * publication approval and report-card approval. Kept free of service
 * imports to avoid cycles; the table updates are the complete domain
 * side-effects (routes record the audit entry).
 */
import { and, eq } from 'drizzle-orm'
import {
  documents,
  exams,
  reportCards,
  resultPublications,
  studentDiscounts,
} from '../../database/schema'
import type { ApprovalDetail } from './approvals'

async function db() {
  return (await import('../utils/db')).db
}

export async function finalizeApprovalRequest(
  detail: ApprovalDetail,
): Promise<void> {
  const { request, steps } = detail
  const decided = [...steps]
    .filter((step) => step.status === 'approved' || step.status === 'rejected')
    .sort((a, b) => b.sequence - a.sequence)[0]
  const now = request.completedAt ?? new Date().toISOString()
  const client = await db()

  switch (request.resourceType) {
    case 'exam': {
      const approved = request.status === 'approved'
      await client
        .update(exams)
        .set({
          moderationStatus: approved ? 'approved' : 'rejected',
          moderatedById: decided?.decidedBy ?? null,
          moderatedAt: decided?.decidedAt ?? now,
          moderationNotes: decided?.notes ?? null,
          paperReleasedAt: approved ? now : null,
          updatedAt: now,
        })
        .where(eq(exams.id, request.resourceId))
      return
    }
    case 'result_publication': {
      if (request.status === 'approved') {
        await client
          .update(resultPublications)
          .set({
            status: 'approved',
            approvedById: decided?.decidedBy ?? null,
            approvedAt: now,
            updatedAt: now,
          })
          .where(
            and(
              eq(resultPublications.id, request.resourceId),
              eq(resultPublications.status, 'submitted'),
            ),
          )
      } else {
        // A rejection returns the register to draft so it can be
        // corrected and resubmitted under a fresh request.
        await client
          .update(resultPublications)
          .set({
            status: 'draft',
            approvalRequestId: null,
            submittedById: null,
            submittedAt: null,
            updatedAt: now,
          })
          .where(
            and(
              eq(resultPublications.id, request.resourceId),
              eq(resultPublications.status, 'submitted'),
            ),
          )
      }
      return
    }
    case 'report_card': {
      await client
        .update(reportCards)
        .set({
          status: request.status === 'approved' ? 'approved' : 'draft',
          approvalRequestId:
            request.status === 'approved' ? request.id : null,
          updatedAt: now,
        })
        .where(
          and(
            eq(reportCards.id, request.resourceId),
            eq(reportCards.status, 'submitted'),
          ),
        )
      return
    }
    // -----------------------------------------------------------------
    // Finance maker-checker (Phase 5). The owning service validates the
    // current record state again before moving money.
    // -----------------------------------------------------------------
    case 'payment_refund': {
      const { applyRefund, rejectRefund } = await import('./refunds')
      if (request.status === 'approved') {
        await applyRefund(request.resourceId, decided?.decidedBy ?? null, decided?.notes ?? null)
      } else {
        await rejectRefund(
          request.resourceId,
          decided?.decidedBy ?? request.requestedBy,
          decided?.notes ?? null,
        )
      }
      return
    }
    case 'expense': {
      const { applyExpenseDecision } = await import('./expenses')
      await applyExpenseDecision(
        request.resourceId,
        request.status === 'approved' ? 'approved' : 'rejected',
        decided?.decidedBy ?? null,
        decided?.notes ?? null,
      )
      return
    }
    case 'budget': {
      const { applyBudgetDecision } = await import('./expenses')
      await applyBudgetDecision(
        request.resourceId,
        request.status === 'approved' ? 'approved' : 'rejected',
        decided?.decidedBy ?? null,
        decided?.notes ?? null,
      )
      return
    }
    case 'payroll_run': {
      const { applyPayrollDecision } = await import('./payroll')
      await applyPayrollDecision(
        request.resourceId,
        request.status === 'approved' ? 'approved' : 'rejected',
        decided?.decidedBy ?? null,
        decided?.notes ?? null,
      )
      return
    }
    case 'student_discount': {
      if (request.status !== 'approved') return
      await client
        .update(studentDiscounts)
        .set({
          isActive: true,
          approvedById: decided?.decidedBy ?? null,
          updatedAt: now,
        })
        .where(eq(studentDiscounts.id, request.resourceId))
      return
    }
    // -----------------------------------------------------------------
    // Document second-person approval (Phase 7). Restricted and
    // confidential documents are decided here; the uploader can never
    // be the approver because the shared policy blocks self-approval.
    // -----------------------------------------------------------------
    case 'document': {
      if (request.status === 'approved') {
        await client
          .update(documents)
          .set({
            status: 'approved',
            approvedById: decided?.decidedBy ?? null,
            approvedAt: now,
            rejectionReason: null,
            approvalRequestId: request.id,
            updatedAt: now,
          })
          .where(
            and(
              eq(documents.id, request.resourceId),
              eq(documents.status, 'submitted'),
            ),
          )
      } else {
        await client
          .update(documents)
          .set({
            status: 'rejected',
            rejectionReason: decided?.notes ?? 'Rejected by approver.',
            approvedById: decided?.decidedBy ?? null,
            approvedAt: now,
            updatedAt: now,
          })
          .where(
            and(
              eq(documents.id, request.resourceId),
              eq(documents.status, 'submitted'),
            ),
          )
      }
      return
    }
    default:
      return
  }
}
