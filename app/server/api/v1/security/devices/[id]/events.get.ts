/** GET /api/v1/security/devices/:id/events — offline sync ledger. */
import { defineEventHandler, getQuery, getRouterParam } from 'h3'
import { requirePermission } from '~/server/utils/auth/rbac'
import { parseQueryData } from '~/server/utils/validation'
import { gateSyncEventListQuerySchema } from '~/shared/schemas'
import { listDeviceSyncEvents } from '~/server/services/gate-devices'

export default defineEventHandler(async (event) => {
  requirePermission(event, 'gate.devices.manage')
  const id = getRouterParam(event, 'id')!
  const query = parseQueryData(gateSyncEventListQuerySchema, getQuery(event))
  return listDeviceSyncEvents(id, query)
})
