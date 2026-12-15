/** GET /api/v1/enrollments/promotions — active cohort for a session. */
import { defineEventHandler, getQuery } from 'h3'
import { requirePermission } from '~/server/utils/auth/rbac'
import { parseQueryData } from '~/server/utils/validation'
import { promotionCandidatesQuerySchema } from '~/shared/schemas'
import { promotionCandidates } from '~/server/services/promotions'

export default defineEventHandler(async (event) => {
  requirePermission(event, 'enrollments.view')
  const query = parseQueryData(promotionCandidatesQuerySchema, getQuery(event))
  return promotionCandidates(query.sessionId)
})
