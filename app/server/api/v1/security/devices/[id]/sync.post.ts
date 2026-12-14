/**
 * POST /api/v1/security/devices/:id/sync
 *
 * Device-authenticated (not user-authenticated): the gate reader sends
 * its queued offline movements with the `x-device-token` header. This
 * route is intentionally absent from the user permission guards; the
 * service verifies the hashed device token, refuses revoked devices and
 * applies the offline safety policy per event.
 */
import { defineEventHandler, getHeader, getRouterParam, readBody } from 'h3'
import { parseBody } from '~/server/utils/validation'
import { gateSyncBatchSchema } from '~/shared/schemas'
import {
  authorizeGateDevice,
  syncGateDeviceEvents,
} from '~/server/services/gate-devices'

export default defineEventHandler(async (event) => {
  const id = getRouterParam(event, 'id')!
  const token = getHeader(event, 'x-device-token') ?? ''
  await authorizeGateDevice(id, token)
  const input = parseBody(gateSyncBatchSchema, await readBody(event))
  return syncGateDeviceEvents(id, input)
})
