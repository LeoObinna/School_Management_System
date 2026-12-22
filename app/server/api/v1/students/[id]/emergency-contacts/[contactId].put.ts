/** PUT /api/v1/students/:id/emergency-contacts/:contactId */
import { defineEventHandler, getRouterParam, readBody } from 'h3'
import { z } from 'zod'
import { requirePermission } from '~/server/utils/auth/rbac'
import { parseBody, parseInput } from '~/server/utils/validation'
import { emergencyContactUpdateSchema, uuidSchema } from '~/shared/schemas'
import { updateEmergencyContact } from '~/server/services/people-records'
import { writeAudit } from '~/server/utils/audit'

export default defineEventHandler(async (event) => {
  const auth = requirePermission(event, 'students.update')
  const ids = parseInput(z.object({ id: uuidSchema, contactId: uuidSchema }), {
    id: getRouterParam(event, 'id'),
    contactId: getRouterParam(event, 'contactId'),
  })
  const data = parseBody(emergencyContactUpdateSchema, await readBody(event))
  const contact = await updateEmergencyContact(ids.id, ids.contactId, data)
  await writeAudit(event, {
    userId: auth.user.id,
    action: 'student.emergency_contact.update',
    resource: 'student',
    resourceId: ids.id,
    description: 'Updated an emergency contact.',
  })
  return contact
})
