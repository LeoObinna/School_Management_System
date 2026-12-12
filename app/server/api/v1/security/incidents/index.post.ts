/** POST /api/v1/security/incidents */
import { defineEventHandler, readBody, setResponseStatus } from 'h3'
import { requireAnyPermission } from '~/server/utils/auth/rbac'
import { parseBody } from '~/server/utils/validation'
import { incidentCreateSchema } from '~/shared/schemas'
import { resolveActorProfile } from '~/server/utils/auth/actor'
import { createIncident } from '~/server/services/security'
import { writeAudit } from '~/server/utils/audit'

export default defineEventHandler(async (event) => {
  const auth = requireAnyPermission(event, [
    'security.incidents.report',
    'security.incidents.manage',
  ])
  const actor = await resolveActorProfile(event, 'security.incidents.manage')
  const input = parseBody(incidentCreateSchema, await readBody(event))
  const incident = await createIncident(input, actor)
  await writeAudit(event, {
    userId: auth.user.id,
    action: 'security.incident.report',
    resource: 'incident_report',
    resourceId: incident.id,
    description: `Incident reported: ${incident.title} (${incident.severity}).`,
  })
  setResponseStatus(event, 201)
  return incident
})
