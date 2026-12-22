/**
 * Termly billing, one-off charges, family bills and family payments
 * (Phase 3). Typed wrappers for the Nitro routes.
 */
import { api } from './api'
import type {
  BillingRunResult,
  FamilyPaymentResult,
  FamilyStatement,
} from '~/shared/types'
import type {
  ChargeRun,
  FamilyPayment,
  FamilyStatementQuery,
  TermBillingRun,
} from '~/shared/schemas'

import type { FeeHead, StudentFeeSelection } from '~/shared/types'
import type {
  FeeHeadCreate,
  FeeHeadOptionCreate,
  FeeHeadOptionUpdate,
  FeeHeadUpdate,
  StudentExtrasBill,
  StudentFeeSelectionInput,
} from '~/shared/schemas'

export const billingApi = {
  billTerm: (body: TermBillingRun) =>
    api.post<BillingRunResult>('/invoices/bulk-term', body),
  addCharge: (body: ChargeRun) =>
    api.post<BillingRunResult>('/invoices/bulk-charge', body),
  familyStatement: (familyId: string, params?: FamilyStatementQuery) =>
    api.get<FamilyStatement>(`/families/${familyId}/statement`, { params }),
  myFamilyBill: (params?: FamilyStatementQuery) =>
    api.get<FamilyStatement>('/parents/me/family-bill', { params }),
  recordFamilyPayment: (familyId: string, body: FamilyPayment) =>
    api.post<FamilyPaymentResult>(`/families/${familyId}/payments`, body),
}

// --- Unified bill rows, options and pupils' sizes/services (Phase 3b) -----

export const feeHeadsApi = {
  list: (all = false) =>
    api.get<{ data: FeeHead[] }>('/fee-heads', { params: all ? { all: '1' } : undefined }),
  create: (body: FeeHeadCreate) => api.post<FeeHead>('/fee-heads', body),
  update: (id: string, body: FeeHeadUpdate) => api.put<FeeHead>(`/fee-heads/${id}`, body),
  addOption: (id: string, body: FeeHeadOptionCreate) =>
    api.post<FeeHead>(`/fee-heads/${id}/options`, body),
  updateOption: (id: string, optionId: string, body: FeeHeadOptionUpdate) =>
    api.put<FeeHead>(`/fee-heads/${id}/options/${optionId}`, body),
  selections: (studentId: string) =>
    api.get<{ data: StudentFeeSelection[] }>(`/students/${studentId}/fee-selections`),
  saveSelection: (studentId: string, body: StudentFeeSelectionInput) =>
    api.put<{ data: StudentFeeSelection[] }>(`/students/${studentId}/fee-selections`, body),
  removeSelection: (studentId: string, feeHeadId: string) =>
    api.del<{ data: StudentFeeSelection[] }>(`/students/${studentId}/fee-selections/${feeHeadId}`),
  billExtras: (studentId: string, body: StudentExtrasBill) =>
    api.post<BillingRunResult>(`/students/${studentId}/bill-extras`, body),
}
