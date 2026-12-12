/** GET /api/v1/reports/owner — owner operations dashboard. */
import { defineEventHandler } from 'h3'
import { requirePermission } from '~/server/utils/auth/rbac'
import { getOwnerDashboard } from '~/server/services/owner-dashboard'

export default defineEventHandler(async (event) => {
  requirePermission(event, 'reports.view')
  return getOwnerDashboard()
})
