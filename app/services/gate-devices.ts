/**
 * Gate device client API (Phase 6).
 *
 * The plaintext token is returned only by `register` and `rotateToken`;
 * the list endpoint exposes the identifying prefix alone.
 */
import { api } from './api'
import type {
  GateDeviceCreate,
  GateDeviceListQuery,
  GateDeviceUpdate,
  GateSyncEventListQuery,
} from '~/shared/schemas'
import type {
  GateDevice,
  GateDeviceRegistration,
  GateSyncEventRecord,
  Paginated,
} from '~/shared/types'

type Params = Record<string, string | number | boolean | undefined>

export const gateDevicesApi = {
  list: (params?: Partial<GateDeviceListQuery>) =>
    api.get<Paginated<GateDevice>>('/security/devices', {
      params: params as Params,
    }),
  register: (body: GateDeviceCreate) =>
    api.post<GateDeviceRegistration>('/security/devices', body),
  update: (id: string, body: GateDeviceUpdate) =>
    api.patch<GateDevice>(`/security/devices/${id}`, body),
  rotateToken: (id: string) =>
    api.post<GateDeviceRegistration>(
      `/security/devices/${id}/rotate-token`,
      {},
    ),
  events: (id: string, params?: Partial<GateSyncEventListQuery>) =>
    api.get<Paginated<GateSyncEventRecord>>(
      `/security/devices/${id}/events`,
      { params: params as Params },
    ),
}
