/** PATCH /api/v1/security/incidents/:id */
import { defineEventHandler, getRouterParam, readBody } from 'h3'
import { requirePermission } from '~/server/utils/auth/rbac'
import { parseBody } from '~/server/utils/validation'
import { incidentUpdateSchema } from '~/shared/schemas'
import { updateIncident } from '~/server/services/security'
import { writeAudit } from '~/server/utils/audit'

export default defineEventHandler(async (event) => {
  const auth = requirePermission(event, 'security.incidents.manage')
  const id = getRouterParam(event, 'id')!
  const input = parseBody(incidentUpdateSchema, await readBody(event))
  const incident = await updateIncident(id, input)
  await writeAudit(event, {
    userId: auth.user.id,
    action: 'security.incident.update',
    resource: 'incident_report',
    resourceId: id,
    description: `Incident updated: ${incident.title}.`,
  })
  return incident
})
