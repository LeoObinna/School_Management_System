/**
 * Shared approval API access layer (Phase 3).
 */
import { api } from './api'
import type { ApprovalDecisionBody, ApprovalListQuery } from '~/shared/schemas'
import type {
  ApprovalRequestDetail,
  ApprovalRequestSummary,
} from '~/shared/types'

type Params = Record<string, string | number | boolean | undefined>

export const approvalsApi = {
  list: (params?: Partial<ApprovalListQuery>) =>
    api.get<{ data: ApprovalRequestSummary[] }>('/approvals', { params }),
  get: (id: string) => api.get<ApprovalRequestDetail>(`/approvals/${id}`),
  decide: (id: string, body: ApprovalDecisionBody) =>
    api.post<ApprovalRequestDetail>(`/approvals/${id}/decision`, body),
}

export type ApprovalsApi = typeof approvalsApi

// Keeps the generic params type referenced for callers passing raw maps.
export type ApprovalQueryParams = Params
