/** POST /api/v1/security/emergency/:id/headcount — teacher head-count. */
import { defineEventHandler, getRouterParam, readBody } from 'h3'
import { requirePermission } from '~/server/utils/auth/rbac'
import { parseBody } from '~/server/utils/validation'
import { emergencyHeadcountSchema } from '~/shared/schemas'
import { resolveActorProfile } from '~/server/utils/auth/actor'
import { upsertHeadcount } from '~/server/services/security'

export default defineEventHandler(async (event) => {
  requirePermission(event, 'security.emergency.respond')
  const id = getRouterParam(event, 'id')!
  const actor = await resolveActorProfile(event, 'security.emergency.respond')
  const input = parseBody(emergencyHeadcountSchema, await readBody(event))
  return upsertHeadcount(id, input, actor)
})
