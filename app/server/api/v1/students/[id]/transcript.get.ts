/** GET /api/v1/students/:id/transcript — multi-session academic record. */
import { defineEventHandler, getRouterParam } from 'h3'
import { requirePermission } from '~/server/utils/auth/rbac'
import { parseInput } from '~/server/utils/validation'
import { idParamSchema } from '~/shared/schemas'
import { resolveActorProfile } from '~/server/utils/auth/actor'
import { getStudentTranscript } from '~/server/services/transcripts'
import { smsForbidden } from '~/server/utils/http-errors'

export default defineEventHandler(async (event) => {
  requirePermission(event, 'report_cards.view')
  const actor = await resolveActorProfile(event, 'report_cards.view')
  const { id } = parseInput(idParamSchema, { id: getRouterParam(event, 'id') })

  // Parents and students are limited to their own record.
  if (!actor.isStaff) {
    const allowed =
      actor.children.includes(id) || actor.studentId === id
    if (!allowed) {
      throw smsForbidden('You can only view your own transcript.')
    }
  }
  return getStudentTranscript(id)
})
