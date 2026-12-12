/** POST /api/v1/security/visitors/pre-registrations/:id/check-in */
import { defineEventHandler, getRouterParam, readBody } from 'h3'
import { requirePermission } from '~/server/utils/auth/rbac'
import { parseBody, parseInput } from '~/server/utils/validation'
import {
  idParamSchema,
  visitorPreRegistrationCheckInSchema,
} from '~/shared/schemas'
import { resolveActorProfile } from '~/server/utils/auth/actor'
import { checkInVisitorPreRegistration } from '~/server/services/security'
import { writeAudit } from '~/server/utils/audit'

export default defineEventHandler(async (event) => {
  const auth = requirePermission(event, 'security.visitors.manage')
  const actor = await resolveActorProfile(event, 'security.visitors.manage')
  const { id } = parseInput(idParamSchema, { id: getRouterParam(event, 'id') })
  const body = parseBody(
    visitorPreRegistrationCheckInSchema,
    (await readBody(event)) ?? {},
  )
  const record = await checkInVisitorPreRegistration(id, body, actor)
  await writeAudit(event, {
    userId: auth.user.id,
    action: 'security.visitor.pre_registration.checkin',
    resource: 'visitor_pre_registration',
    resourceId: id,
    description: `Checked in pre-registered visitor ${record.visitorName}.`,
  })
  return record
})
