/** GET /api/v1/events */
import { defineEventHandler, getQuery } from 'h3'
import { requirePermission } from '~/server/utils/auth/rbac'
import { resolveActorProfile } from '~/server/utils/auth/actor'
import { parseQueryData } from '~/server/utils/validation'
import { eventListQuerySchema } from '~/shared/schemas'
import { audiencesForViewer } from '~/shared/utils/audience'
import { listEvents } from '~/server/services/events'

export default defineEventHandler(async (event) => {
  requirePermission(event, 'events.view')
  const query = parseQueryData(eventListQuerySchema, getQuery(event))
  // `events.manage` marks staff; everyone else sees published/cancelled
  // events targeted at their audience (README §7).
  const actor = await resolveActorProfile(event, 'events.manage')
  const audiences = audiencesForViewer({
    isStaff: actor.isStaff,
    teacherId: actor.teacherId,
    studentId: actor.studentId,
    childCount: actor.children.length,
  })
  return listEvents(query, {
    familyVisible: !actor.isStaff,
    audiences,
  })
})
