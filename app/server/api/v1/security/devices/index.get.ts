/** GET /api/v1/security/devices — list registered gate devices. */
import { defineEventHandler, getQuery } from 'h3'
import { requirePermission } from '~/server/utils/auth/rbac'
import { parseQueryData } from '~/server/utils/validation'
import { gateDeviceListQuerySchema } from '~/shared/schemas'
import { listGateDevices } from '~/server/services/gate-devices'

export default defineEventHandler(async (event) => {
  requirePermission(event, 'gate.devices.manage')
  const query = parseQueryData(gateDeviceListQuerySchema, getQuery(event))
  return listGateDevices(query)
})
