/** PUT /api/v1/students/:id/health — create or update the health profile. */
import { defineEventHandler, getRouterParam, readBody } from 'h3'
import { requirePermission } from '~/server/utils/auth/rbac'
import { parseBody, parseInput } from '~/server/utils/validation'
import { idParamSchema, studentHealthSchema } from '~/shared/schemas'
import { changedFieldNames, saveStudentHealth } from '~/server/services/people-records'
import { writeAudit } from '~/server/utils/audit'

export default defineEventHandler(async (event) => {
  const auth = requirePermission(event, 'students.health.manage')
  const { id } = parseInput(idParamSchema, { id: getRouterParam(event, 'id') })
  const data = parseBody(studentHealthSchema, await readBody(event))
  const health = await saveStudentHealth(id, data, auth.user.id)
  // Field names only: health details never enter the audit log.
  await writeAudit(event, {
    userId: auth.user.id,
    action: 'student.health.update',
    resource: 'student',
    resourceId: id,
    description: `Updated health profile fields: ${changedFieldNames(data).join(', ')}.`,
  })
  return health
})
