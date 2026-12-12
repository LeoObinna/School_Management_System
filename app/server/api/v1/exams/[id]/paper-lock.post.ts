/** POST /api/v1/exams/:id/paper-lock — lock or release the exam paper. */
import { defineEventHandler, getRouterParam, readBody } from 'h3'
import { requirePermission } from '~/server/utils/auth/rbac'
import { parseBody, parseInput } from '~/server/utils/validation'
import { examPaperLockSchema, idParamSchema } from '~/shared/schemas'
import { setExamPaperLock } from '~/server/services/exams'
import { writeAudit } from '~/server/utils/audit'

export default defineEventHandler(async (event) => {
  const auth = requirePermission(event, 'exam_results.approve')
  const { id } = parseInput(idParamSchema, { id: getRouterParam(event, 'id') })
  const input = parseBody(examPaperLockSchema, await readBody(event))
  const exam = await setExamPaperLock(id, input.locked, auth.user.id)
  await writeAudit(event, {
    userId: auth.user.id,
    action: input.locked ? 'exam.paper.lock' : 'exam.paper.unlock',
    resource: 'exam',
    resourceId: id,
    description: `${input.locked ? 'Locked' : 'Unlocked'} exam paper "${exam.name}".`,
  })
  return exam
})
