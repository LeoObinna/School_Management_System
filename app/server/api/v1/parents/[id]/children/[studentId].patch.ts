/** PATCH /api/v1/parents/:id/children/:studentId (Phase 4) */
import { defineEventHandler, getRouterParam, readBody } from 'h3'
import { requirePermission } from '~/server/utils/auth/rbac'
import { parseBody, parseInput } from '~/server/utils/validation'
import { idParamSchema } from '~/shared/schemas'
import { guardianChildPermissionsUpdateSchema } from '~/shared/schemas/parents'
import {
  getGuardianLink,
  updateGuardianChildPermissions,
} from '~/server/services/guardians'
import { writeAudit } from '~/server/utils/audit'

export default defineEventHandler(async (event) => {
  const auth = requirePermission(event, 'parents.update')
  const { id } = parseInput(idParamSchema, { id: getRouterParam(event, 'id') })
  const { id: studentId } = parseInput(idParamSchema, {
    id: getRouterParam(event, 'studentId'),
  })
  const data = parseBody(
    guardianChildPermissionsUpdateSchema,
    await readBody(event),
  )
  const before = await getGuardianLink(id, studentId)
  const after = await updateGuardianChildPermissions(id, studentId, data)
  await writeAudit(event, {
    userId: auth.user.id,
    action: 'guardian.permissions.update',
    resource: 'student_parent',
    resourceId: `${id}:${studentId}`,
    description: 'Updated per-child guardian permissions.',
    before: { ...before },
    after: { ...after },
    sensitivity: 'restricted',
  })
  return after
})
