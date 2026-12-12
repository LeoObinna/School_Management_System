/** POST /api/v1/students/:id/exit — withdrawal / graduation / transfer. */
import { defineEventHandler, getRouterParam, readBody } from 'h3'
import { requirePermission } from '~/server/utils/auth/rbac'
import { parseBody, parseInput } from '~/server/utils/validation'
import { idParamSchema, studentExitCreateSchema } from '~/shared/schemas'
import { recordStudentExit } from '~/server/services/people'
import { writeAudit } from '~/server/utils/audit'
import { revokeAllSessions } from '~/server/utils/auth/revocation'

export default defineEventHandler(async (event) => {
  const auth = requirePermission(event, 'students.update')
  const { id } = parseInput(idParamSchema, { id: getRouterParam(event, 'id') })
  const input = parseBody(studentExitCreateSchema, await readBody(event))
  const student = await recordStudentExit(id, input)
  if (student.userId) {
    await revokeAllSessions(event, student.userId)
  }
  await writeAudit(event, {
    userId: auth.user.id,
    action: `student.exit.${input.reason}`,
    resource: 'student',
    resourceId: id,
    description: `Recorded ${input.reason} for ${student.firstName} ${student.lastName} (${input.exitDate}).`,
  })
  return student
})
