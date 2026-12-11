/** GET /api/v1/parents/:id */
import { defineEventHandler, getRouterParam } from 'h3'
import { requirePermission } from '~/server/utils/auth/rbac'
import {
  canReadParentRow,
  resolvePeopleAccess,
} from '~/server/utils/auth/people-access'
import { smsForbidden } from '~/server/utils/http-errors'
import { parseInput } from '~/server/utils/validation'
import { idParamSchema } from '~/shared/schemas'
import { getParentOrThrow } from '~/server/services/people'

export default defineEventHandler(async (event) => {
  requirePermission(event, 'parents.view')
  const { id } = parseInput(idParamSchema, { id: getRouterParam(event, 'id') })
  const parent = await getParentOrThrow(id)
  // Guardians may read only their own profile; teachers holding
  // `parents.view` do not get the whole guardian directory.
  const access = await resolvePeopleAccess(event, 'parents.update')
  if (!canReadParentRow(access, parent)) {
    throw smsForbidden('You do not have access to this guardian.')
  }
  return parent
})
