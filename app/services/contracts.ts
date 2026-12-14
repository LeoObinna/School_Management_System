/**
 * HR contracts client API (Phase 6).
 *
 * HR drafts and submits; a holder of `staff.contracts.approve` decides.
 */
import { api } from './api'
import type {
  StaffContractCreate,
  StaffContractDecision,
  StaffContractListQuery,
  StaffContractTerminate,
  StaffContractUpdate,
} from '~/shared/schemas'
import type { Paginated, StaffContractItem } from '~/shared/types'

type Params = Record<string, string | number | boolean | undefined>

export const contractsApi = {
  list: (params?: Partial<StaffContractListQuery>) =>
    api.get<Paginated<StaffContractItem>>('/staff/contracts', {
      params: params as Params,
    }),
  get: (id: string) =>
    api.get<StaffContractItem>(`/staff/contracts/${id}`),
  create: (body: StaffContractCreate) =>
    api.post<StaffContractItem>('/staff/contracts', body),
  update: (id: string, body: StaffContractUpdate) =>
    api.patch<StaffContractItem>(`/staff/contracts/${id}`, body),
  submit: (id: string) =>
    api.post<StaffContractItem>(`/staff/contracts/${id}/submit`, {}),
  decide: (id: string, body: StaffContractDecision) =>
    api.post<StaffContractItem>(`/staff/contracts/${id}/decision`, body),
  terminate: (id: string, body: StaffContractTerminate) =>
    api.post<StaffContractItem>(`/staff/contracts/${id}/terminate`, body),
}
