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
