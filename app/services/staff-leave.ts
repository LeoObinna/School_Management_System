/**
 * Staff leave client API (Phase 26).
 *
 * Teachers and staff file and list their own leave; administrators with
 * `staff.leave.manage` decide on requests.
 */
import { api } from './api'
import type {
  StaffLeaveCreate,
  StaffLeaveDecision,
  StaffLeaveListQuery,
} from '~/shared/schemas'
import type { Paginated, StaffLeaveRequestItem } from '~/shared/types'

type Params = Record<string, string | number | boolean | undefined>

export const staffLeaveApi = {
  list: (params?: Partial<StaffLeaveListQuery>) =>
    api.get<Paginated<StaffLeaveRequestItem>>('/staff/leave', {
      params: params as Params,
    }),
  create: (body: StaffLeaveCreate) =>
    api.post<StaffLeaveRequestItem>('/staff/leave', body),
  decide: (id: string, body: StaffLeaveDecision) =>
    api.post<StaffLeaveRequestItem>(`/staff/leave/${id}/decision`, body),
}
