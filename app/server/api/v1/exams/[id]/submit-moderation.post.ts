/** POST /api/v1/exams/:id/submit-moderation */
import { defineEventHandler, getRouterParam } from 'h3'
import { requirePermission } from '~/server/utils/auth/rbac'
import { parseInput } from '~/server/utils/validation'
import { idParamSchema } from '~/shared/schemas'
import { submitExamForModeration } from '~/server/services/exams'
import { writeAudit } from '~/server/utils/audit'

export default defineEventHandler(async (event) => {
  const auth = requirePermission(event, 'exams.update')
  const { id } = parseInput(idParamSchema, { id: getRouterParam(event, 'id') })
  const exam = await submitExamForModeration(id, {
    userId: auth.user.id,
    roleSlugs: auth.roles,
  })
  await writeAudit(event, {
    userId: auth.user.id,
    action: 'exam.moderation.submit',
    resource: 'exam',
    resourceId: id,
    description: `Exam "${exam.name}" sent for moderation.`,
  })
  return exam
})
