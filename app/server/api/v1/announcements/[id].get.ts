/** GET /api/v1/announcements/:id */
import { familyTargetViewer } from '~/server/utils/announcement-scope'
import { db } from '~/server/utils/db'
import { defineEventHandler, getRouterParam } from 'h3'
import { requirePermission } from '~/server/utils/auth/rbac'
import { resolveActorProfile } from '~/server/utils/auth/actor'
import { parseInput } from '~/server/utils/validation'
import { idParamSchema } from '~/shared/schemas'
import { audiencesForViewer } from '~/shared/utils/audience'
import { getAnnouncement } from '~/server/services/communication'

export default defineEventHandler(async (event) => {
  requirePermission(event, 'announcements.view')
  const { id } = parseInput(idParamSchema, { id: getRouterParam(event, 'id') })
  const actor = await resolveActorProfile(event, 'announcements.create')
  const audiences = audiencesForViewer({
    isStaff: actor.isStaff,
    teacherId: actor.teacherId,
    studentId: actor.studentId,
    childCount: actor.children.length,
  })
  // Pupils and parents see a targeted notice only if it is for them.
  const familyViewer = actor.isStaff ? null : await familyTargetViewer(db, actor)
  return getAnnouncement(id, {
    publishedOnly: !actor.isStaff,
    audiences,
    familyViewer,
  })
})
