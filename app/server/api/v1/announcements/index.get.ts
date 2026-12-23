/** GET /api/v1/announcements */
import { familyTargetViewer } from '~/server/utils/announcement-scope'
import { db } from '~/server/utils/db'
import { defineEventHandler, getQuery } from 'h3'
import { requirePermission } from '~/server/utils/auth/rbac'
import { resolveActorProfile } from '~/server/utils/auth/actor'
import { parseQueryData } from '~/server/utils/validation'
import { announcementListQuerySchema } from '~/shared/schemas'
import { audiencesForViewer } from '~/shared/utils/audience'
import { listAnnouncements } from '~/server/services/communication'

export default defineEventHandler(async (event) => {
  requirePermission(event, 'announcements.view')
  const query = parseQueryData(announcementListQuerySchema, getQuery(event))
  // `announcements.create` marks staff; everyone else is narrowed to
  // published posts targeted at their audience (README §7).
  const actor = await resolveActorProfile(event, 'announcements.create')
  const audiences = audiencesForViewer({
    isStaff: actor.isStaff,
    teacherId: actor.teacherId,
    studentId: actor.studentId,
    childCount: actor.children.length,
  })
  // Pupils and parents see a targeted notice only if it is for them.
  const familyViewer = actor.isStaff ? null : await familyTargetViewer(db, actor)
  return listAnnouncements(query, {
    publishedOnly: !actor.isStaff,
    audiences,
    familyViewer,
  })
})
