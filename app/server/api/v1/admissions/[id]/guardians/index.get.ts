/** GET /api/v1/admissions/:id/guardians */
import { defineEventHandler, getRouterParam } from 'h3'
import { requirePermission } from '~/server/utils/auth/rbac'
import { parseInput } from '~/server/utils/validation'
import { idParamSchema } from '~/shared/schemas'
import { listGuardians } from '~/server/services/admission-guardians'
import { db } from '~/server/utils/db'

export default defineEventHandler(async (event) => {
  requirePermission(event, 'admissions.view')
  const { id } = parseInput(idParamSchema, {
    id: getRouterParam(event, 'id'),
  })
  return { guardians: await listGuardians(db, id) }
})
