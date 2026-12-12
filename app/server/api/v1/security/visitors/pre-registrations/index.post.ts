/** POST /api/v1/security/visitors/pre-registrations */
import { defineEventHandler, readBody, setResponseStatus } from 'h3'
import { requirePermission } from '~/server/utils/auth/rbac'
import { parseBody } from '~/server/utils/validation'
import { visitorPreRegistrationCreateSchema } from '~/shared/schemas'
import { resolveActorProfile } from '~/server/utils/auth/actor'
import { createVisitorPreRegistration } from '~/server/services/security'
import { writeAudit } from '~/server/utils/audit'

export default defineEventHandler(async (event) => {
  const auth = requirePermission(event, 'security.visitors.manage')
  const actor = await resolveActorProfile(event, 'security.visitors.manage')
  const input = parseBody(
    visitorPreRegistrationCreateSchema,
    await readBody(event),
  )
  const record = await createVisitorPreRegistration(input, actor)
  await writeAudit(event, {
    userId: auth.user.id,
    action: 'security.visitor.pre_register',
    resource: 'visitor_pre_registration',
    resourceId: record.id,
    description: `Pre-registered ${record.visitorName} for ${record.hostName}.`,
  })
  setResponseStatus(event, 201)
  return record
})
