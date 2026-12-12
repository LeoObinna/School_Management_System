/** POST /api/v1/security/visitors */
import { defineEventHandler, readBody, setResponseStatus } from 'h3'
import { requirePermission } from '~/server/utils/auth/rbac'
import { parseBody } from '~/server/utils/validation'
import { visitorCreateSchema } from '~/shared/schemas'
import { resolveActorProfile } from '~/server/utils/auth/actor'
import { createVisitor } from '~/server/services/security'
import { writeAudit } from '~/server/utils/audit'

export default defineEventHandler(async (event) => {
  const auth = requirePermission(event, 'security.visitors.manage')
  const actor = await resolveActorProfile(event, 'security.visitors.manage')
  const input = parseBody(visitorCreateSchema, await readBody(event))
  const visitor = await createVisitor(input, actor)
  await writeAudit(event, {
    userId: auth.user.id,
    action: 'security.visitor.checkin',
    resource: 'visitor_log',
    resourceId: visitor.id,
    description: `Visitor ${visitor.visitorName} checked in.`,
  })
  setResponseStatus(event, 201)
  return visitor
})
