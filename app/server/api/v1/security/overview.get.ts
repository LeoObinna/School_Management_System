/** GET /api/v1/security/overview — today's gate/safety counters. */
import { defineEventHandler } from 'h3'
import { requirePermission } from '~/server/utils/auth/rbac'
import { getSecurityOverview } from '~/server/services/security'

export default defineEventHandler(async (event) => {
  requirePermission(event, 'security.view')
  return getSecurityOverview()
})
