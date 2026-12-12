/** GET /api/v1/security/campus — live who-is-on-campus list (§19). */
import { defineEventHandler } from 'h3'
import { requirePermission } from '~/server/utils/auth/rbac'
import { getCampusPresence } from '~/server/services/security'

export default defineEventHandler(async (event) => {
  requirePermission(event, 'security.view')
  return getCampusPresence()
})
