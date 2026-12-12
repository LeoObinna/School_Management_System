/** GET /api/v1/students/me/profile — server-scoped student self profile */
import { defineEventHandler } from 'h3'
import { requirePermission } from '~/server/utils/auth/rbac'
import { resolveActorProfile } from '~/server/utils/auth/actor'
import { smsNotFound } from '~/server/utils/http-errors'
import { getStudentProfile } from '~/server/services/people'

export default defineEventHandler(async (event) => {
  requirePermission(event, 'dashboard.view')
  const actor = await resolveActorProfile(event, 'dashboard.view')
  if (!actor.studentId) {
    throw smsNotFound('No student profile linked to this account.')
  }
  return getStudentProfile(actor.studentId)
})
