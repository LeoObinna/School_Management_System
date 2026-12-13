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
  exams,
  reportCards,
  resultPublications,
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
    default:
      return
  }
}
