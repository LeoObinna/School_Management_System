/** GET /api/v1/events/:id */
import { defineEventHandler, getRouterParam } from 'h3'
import { requirePermission } from '~/server/utils/auth/rbac'
import { resolveActorProfile } from '~/server/utils/auth/actor'
import { parseInput } from '~/server/utils/validation'
import { idParamSchema } from '~/shared/schemas'
import { audiencesForViewer } from '~/shared/utils/audience'
import { getEvent } from '~/server/services/events'

export default defineEventHandler(async (event) => {
  requirePermission(event, 'events.view')
  const { id } = parseInput(idParamSchema, { id: getRouterParam(event, 'id') })
  const actor = await resolveActorProfile(event, 'events.manage')
  const audiences = audiencesForViewer({
    isStaff: actor.isStaff,
    teacherId: actor.teacherId,
    studentId: actor.studentId,
    childCount: actor.children.length,
  })
  return getEvent(id, {
    familyVisible: !actor.isStaff,
    audiences,
  })
})
