/** POST /api/v1/security/emergency — trigger an emergency alert. */
import { defineEventHandler, readBody, setResponseStatus } from 'h3'
import { requirePermission } from '~/server/utils/auth/rbac'
import { parseBody } from '~/server/utils/validation'
import { emergencyCreateSchema } from '~/shared/schemas'
import { resolveActorProfile } from '~/server/utils/auth/actor'
import { createEmergency } from '~/server/services/security'
import { writeAudit } from '~/server/utils/audit'

export default defineEventHandler(async (event) => {
  const auth = requirePermission(event, 'security.emergency.manage')
  const actor = await resolveActorProfile(event, 'security.emergency.manage')
  const input = parseBody(emergencyCreateSchema, await readBody(event))
  const alert = await createEmergency(input, actor)
  await writeAudit(event, {
    userId: auth.user.id,
    action: 'security.emergency.start',
    resource: 'emergency_alert',
    resourceId: alert.id,
    description: `Emergency started: ${alert.type}.`,
  })
  setResponseStatus(event, 201)
  return alert
})
