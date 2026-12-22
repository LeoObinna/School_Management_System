/** DELETE /api/v1/students/:id/emergency-contacts/:contactId */
import { defineEventHandler, getRouterParam } from 'h3'
import { z } from 'zod'
import { requirePermission } from '~/server/utils/auth/rbac'
import { parseInput } from '~/server/utils/validation'
import { uuidSchema } from '~/shared/schemas'
import { deleteEmergencyContact } from '~/server/services/people-records'
import { writeAudit } from '~/server/utils/audit'

export default defineEventHandler(async (event) => {
  const auth = requirePermission(event, 'students.update')
  const ids = parseInput(z.object({ id: uuidSchema, contactId: uuidSchema }), {
    id: getRouterParam(event, 'id'),
    contactId: getRouterParam(event, 'contactId'),
  })
  await deleteEmergencyContact(ids.id, ids.contactId)
  await writeAudit(event, {
    userId: auth.user.id,
    action: 'student.emergency_contact.delete',
    resource: 'student',
    resourceId: ids.id,
    description: 'Removed an emergency contact.',
  })
  return { message: 'Emergency contact removed.' }
})
