/** POST /api/v1/security/emergency/:id/resolve */
import { defineEventHandler, getRouterParam } from 'h3'
import { requirePermission } from '~/server/utils/auth/rbac'
import { resolveActorProfile } from '~/server/utils/auth/actor'
import { resolveEmergency } from '~/server/services/security'
import { writeAudit } from '~/server/utils/audit'

export default defineEventHandler(async (event) => {
  const auth = requirePermission(event, 'security.emergency.manage')
  const id = getRouterParam(event, 'id')!
  const actor = await resolveActorProfile(event, 'security.emergency.manage')
  const alert = await resolveEmergency(id, actor)
  await writeAudit(event, {
    userId: auth.user.id,
    action: 'security.emergency.resolve',
    resource: 'emergency_alert',
    resourceId: id,
    description: `Emergency resolved: ${alert.type}.`,
  })
  return alert
})
