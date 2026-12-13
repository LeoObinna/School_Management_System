/** POST /api/v1/report-cards/:id/approval-request */
import { defineEventHandler, getRouterParam } from 'h3'
import { requirePermission } from '~/server/utils/auth/rbac'
import { parseInput } from '~/server/utils/validation'
import { idParamSchema } from '~/shared/schemas'
import {
  getActor,
  submitReportCardForApproval,
} from '~/server/services/exams'
import { writeAudit } from '~/server/utils/audit'

export default defineEventHandler(async (event) => {
  const auth = requirePermission(event, 'report_cards.generate')
  const { id } = parseInput(idParamSchema, {
    id: getRouterParam(event, 'id'),
  })
  const actor = await getActor(auth, 'report_cards.generate')
  const card = await submitReportCardForApproval(id, actor)
  await writeAudit(event, {
    userId: auth.user.id,
    action: 'report_card.submit_approval',
    resource: 'report_card',
    resourceId: card.id,
    description: `Submitted report card for ${card.studentName} for Principal approval.`,
  })
  return card
})
