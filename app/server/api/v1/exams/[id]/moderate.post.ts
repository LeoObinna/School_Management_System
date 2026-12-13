/** POST /api/v1/exams/:id/moderate — head-of-department decision. */
import { defineEventHandler, getRouterParam, readBody } from 'h3'
import { requirePermission } from '~/server/utils/auth/rbac'
import { parseBody, parseInput } from '~/server/utils/validation'
import { examModerationDecisionSchema, idParamSchema } from '~/shared/schemas'
import { moderateExam } from '~/server/services/exams'
import { writeAudit } from '~/server/utils/audit'

export default defineEventHandler(async (event) => {
  const auth = requirePermission(event, 'exam_results.approve')
  const { id } = parseInput(idParamSchema, { id: getRouterParam(event, 'id') })
  const input = parseBody(examModerationDecisionSchema, await readBody(event))
  const exam = await moderateExam(id, input, {
    userId: auth.user.id,
    roleSlugs: auth.roles,
  })
  await writeAudit(event, {
    userId: auth.user.id,
    action: `exam.moderation.${input.decision}`,
    resource: 'exam',
    resourceId: id,
    description: `Exam "${exam.name}" ${input.decision}.`,
  })
  return exam
})
