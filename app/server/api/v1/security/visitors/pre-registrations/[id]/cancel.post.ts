/** POST /api/v1/security/visitors/pre-registrations/:id/cancel */
import { defineEventHandler, getRouterParam } from 'h3'
import { requirePermission } from '~/server/utils/auth/rbac'
import { parseInput } from '~/server/utils/validation'
import { idParamSchema } from '~/shared/schemas'
import { cancelVisitorPreRegistration } from '~/server/services/security'
import { writeAudit } from '~/server/utils/audit'

export default defineEventHandler(async (event) => {
  const auth = requirePermission(event, 'security.visitors.manage')
  const { id } = parseInput(idParamSchema, { id: getRouterParam(event, 'id') })
  const record = await cancelVisitorPreRegistration(id)
  await writeAudit(event, {
    userId: auth.user.id,
    action: 'security.visitor.pre_registration.cancel',
    resource: 'visitor_pre_registration',
    resourceId: id,
    description: `Cancelled pre-registration for ${record.visitorName}.`,
  })
  return record
})
