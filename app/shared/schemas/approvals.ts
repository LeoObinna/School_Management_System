/**
 * Shared approval decision payload (§5.6).
 *
 * The domain services decide what an approval means; this schema only
 * validates the decision request itself.
 */
import { z } from 'zod'

export const approvalDecisionBodySchema = z.object({
  decision: z.enum(['approve', 'reject']),
  notes: z.string().trim().max(2000).nullable().optional(),
})
export type ApprovalDecisionBody = z.infer<typeof approvalDecisionBodySchema>

export const approvalListQuerySchema = z.object({
  status: z.enum(['pending', 'approved', 'rejected', 'cancelled']).optional(),
  resourceType: z.string().trim().max(100).optional(),
  resourceId: z.string().trim().max(100).optional(),
})
export type ApprovalListQuery = z.infer<typeof approvalListQuerySchema>
