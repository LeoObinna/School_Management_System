/** POST /api/v1/students/:id/emergency-contacts */
import { defineEventHandler, getRouterParam, readBody, setResponseStatus } from 'h3'
import { requirePermission } from '~/server/utils/auth/rbac'
import { parseBody, parseInput } from '~/server/utils/validation'
import { emergencyContactCreateSchema, idParamSchema } from '~/shared/schemas'
import { createEmergencyContact } from '~/server/services/people-records'
import { writeAudit } from '~/server/utils/audit'

export default defineEventHandler(async (event) => {
  const auth = requirePermission(event, 'students.update')
  const { id } = parseInput(idParamSchema, { id: getRouterParam(event, 'id') })
  const data = parseBody(emergencyContactCreateSchema, await readBody(event))
  const contact = await createEmergencyContact(id, data)
  await writeAudit(event, {
    userId: auth.user.id,
    action: 'student.emergency_contact.create',
    resource: 'student',
    resourceId: id,
    description: 'Added an emergency contact.',
  })
  setResponseStatus(event, 201)
  return contact
})
