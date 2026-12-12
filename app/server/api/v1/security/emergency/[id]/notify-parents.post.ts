/** POST /api/v1/security/emergency/:id/notify-parents — mass broadcast. */
import { defineEventHandler, getRouterParam, readBody } from 'h3'
import { requirePermission } from '~/server/utils/auth/rbac'
import { parseBody, parseInput } from '~/server/utils/validation'
import { emergencyNotifyParentsSchema, idParamSchema } from '~/shared/schemas'
import { resolveActorProfile } from '~/server/utils/auth/actor'
import { notifyParentsOfEmergency } from '~/server/services/security'
import { writeAudit } from '~/server/utils/audit'

export default defineEventHandler(async (event) => {
  const auth = requirePermission(event, 'security.emergency.manage')
  const actor = await resolveActorProfile(event, 'security.emergency.manage')
  const { id } = parseInput(idParamSchema, { id: getRouterParam(event, 'id') })
  const body = parseBody(
    emergencyNotifyParentsSchema,
    (await readBody(event)) ?? {},
  )
  const result = await notifyParentsOfEmergency(id, body, actor)
  await writeAudit(event, {
    userId: auth.user.id,
    action: 'security.emergency.notify_parents',
    resource: 'emergency_alert',
    resourceId: id,
    description: `Broadcast emergency to ${result.recipients} parent account(s).`,
  })
  return result
})
