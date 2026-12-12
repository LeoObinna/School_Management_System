/** GET /api/v1/report-cards/:id */
import { defineEventHandler, getRouterParam } from 'h3'
import { requirePermission } from '~/server/utils/auth/rbac'
import { parseInput } from '~/server/utils/validation'
import { idParamSchema } from '~/shared/schemas'
import { getActor, getReportCard } from '~/server/services/exams'

export default defineEventHandler(async (event) => {
  const auth = requirePermission(event, 'report_cards.view')
  const { id } = parseInput(idParamSchema, {
    id: getRouterParam(event, 'id'),
  })
  const actor = await getActor(auth, 'report_cards.view')
  return getReportCard(id, actor, event)
})
