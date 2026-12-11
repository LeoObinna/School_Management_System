/**
 * GET /api/v1/parents — guardian directory.
 *
 * `parents.view` is also granted to teachers (for classroom context), so
 * the directory itself additionally requires a staff-level permission:
 * only admins or holders of `parents.update` may list every guardian.
 */
import { defineEventHandler, getQuery } from 'h3'
import { requirePermission } from '~/server/utils/auth/rbac'
import { resolvePeopleAccess } from '~/server/utils/auth/people-access'
import { smsForbidden } from '~/server/utils/http-errors'
import { parseQueryData } from '~/server/utils/validation'
import { parentListQuerySchema } from '~/shared/schemas'
import { listParents } from '~/server/services/people'

export default defineEventHandler(async (event) => {
  requirePermission(event, 'parents.view')
  const access = await resolvePeopleAccess(event, 'parents.update')
  if (!access.isStaff) {
    throw smsForbidden('You do not have access to the guardian directory.')
  }
  const query = parseQueryData(parentListQuerySchema, getQuery(event))
  return listParents(query)
})
