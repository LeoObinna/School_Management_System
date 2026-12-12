/** POST /api/v1/students/:id/restore — reverse an exit/archive. */
import { defineEventHandler, getRouterParam } from 'h3'
import { requirePermission } from '~/server/utils/auth/rbac'
import { parseInput } from '~/server/utils/validation'
import { idParamSchema } from '~/shared/schemas'
import { restoreStudent } from '~/server/services/people'
import { writeAudit } from '~/server/utils/audit'

export default defineEventHandler(async (event) => {
  const auth = requirePermission(event, 'students.update')
  const { id } = parseInput(idParamSchema, { id: getRouterParam(event, 'id') })
  const student = await restoreStudent(id)
  await writeAudit(event, {
    userId: auth.user.id,
    action: 'student.restore',
    resource: 'student',
    resourceId: id,
    description: `Restored ${student.firstName} ${student.lastName} to active.`,
  })
  return student
})
