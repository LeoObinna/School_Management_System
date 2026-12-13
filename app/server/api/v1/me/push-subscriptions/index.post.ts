/** POST /api/v1/me/push-subscriptions (Phase 4) */
import { defineEventHandler, readBody, setResponseStatus } from 'h3'
import { requireUser } from '~/server/utils/auth/rbac'
import { parseBody } from '~/server/utils/validation'
import { pushSubscriptionCreateSchema } from '~/shared/schemas'
import { registerPushSubscription } from '~/server/services/push-subscriptions'

export default defineEventHandler(async (event) => {
  const auth = requireUser(event)
  const data = parseBody(pushSubscriptionCreateSchema, await readBody(event))
  const subscription = await registerPushSubscription(auth.user.id, data)
  setResponseStatus(event, 201)
  return subscription
})
