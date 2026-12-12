/**
 * GET /api/v1/security/incidents
 * Teachers with `security.incidents.report` see only the incidents they
 * reported; staff with `security.incidents.manage` see everything.
 */
import { defineEventHandler, getQuery } from 'h3'
import { requireAnyPermission } from '~/server/utils/auth/rbac'
import { parseQueryData } from '~/server/utils/validation'
import { incidentListQuerySchema } from '~/shared/schemas'
import { resolveActorProfile } from '~/server/utils/auth/actor'
import { listIncidents } from '~/server/services/security'

export default defineEventHandler(async (event) => {
  requireAnyPermission(event, [
    'security.view',
    'security.incidents.report',
    'security.incidents.manage',
  ])
  const query = parseQueryData(incidentListQuerySchema, getQuery(event))
  const actor = await resolveActorProfile(event, 'security.incidents.manage')
  return listIncidents(query, actor)
})
