/** POST /api/v1/security/visitors/:id/checkout */
import { defineEventHandler, getRouterParam } from 'h3'
import { requirePermission } from '~/server/utils/auth/rbac'
import { resolveActorProfile } from '~/server/utils/auth/actor'
import { checkOutVisitor } from '~/server/services/security'
import { writeAudit } from '~/server/utils/audit'

export default defineEventHandler(async (event) => {
  const auth = requirePermission(event, 'security.visitors.manage')
  const id = getRouterParam(event, 'id')!
  const actor = await resolveActorProfile(event, 'security.visitors.manage')
  const visitor = await checkOutVisitor(id, actor)
  await writeAudit(event, {
    userId: auth.user.id,
    action: 'security.visitor.checkout',
    resource: 'visitor_log',
    resourceId: id,
    description: `Visitor ${visitor.visitorName} checked out.`,
  })
  return visitor
})
