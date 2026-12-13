/** DELETE /api/v1/me/push-subscriptions/:id (Phase 4) */
import { defineEventHandler, getRouterParam } from 'h3'
import { requireUser } from '~/server/utils/auth/rbac'
import { parseInput } from '~/server/utils/validation'
import { idParamSchema } from '~/shared/schemas'
import { revokePushSubscription } from '~/server/services/push-subscriptions'

export default defineEventHandler(async (event) => {
  const auth = requireUser(event)
  const { id } = parseInput(idParamSchema, { id: getRouterParam(event, 'id') })
  return revokePushSubscription(auth.user.id, id)
})
