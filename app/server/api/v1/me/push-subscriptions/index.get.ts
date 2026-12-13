/** GET /api/v1/me/push-subscriptions (Phase 4) */
import { defineEventHandler } from 'h3'
import { requireUser } from '~/server/utils/auth/rbac'
import { listPushSubscriptions } from '~/server/services/push-subscriptions'

export default defineEventHandler(async (event) => {
  const auth = requireUser(event)
  return listPushSubscriptions(auth.user.id)
})
