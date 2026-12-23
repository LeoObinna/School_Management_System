/**
 * Finance API access layer (README §19, Phase 8).
 * Centralized — components never call $fetch directly.
 */
import { api } from './api'
import type {
  FeeStructureDetail,
  FinanceApprovalRequest,
  FinanceSummary,
  InvoiceAdjustmentResult,
  InvoiceVoidResult,
  InvoiceDetail,
  InvoiceInstalment,
  InvoiceListItem,
  OfficeBankDetails,
  OutstandingRow,
  Paginated,
  PaymentDetail,
  PaymentListResult,
  PaymentReceipt,
  PaymentRefundResult,
  PaystackConfigStatus,
  PaystackInitializeResult,
  PaystackVerifyResult,
  StudentDiscount,
  StudentDiscountWithStudent,
} from '~/shared/types'
import type {
  FeeStructureCreate,
  FeeStructureListQuery,
  FeeStructureUpdate,
  FeeItemUpsert,
  FinanceApprovalApprove,
  FinanceApprovalReject,
  FinanceApprovalRequestQuery,
  FinanceSummaryQuery,
  InstalmentPlanCreate,
  InvoiceAdjustmentCreate,
  InvoiceCreate,
  InvoiceListQuery,
  InvoiceUpdate,
  OutstandingQuery,
  PaymentCreate,
  PaymentListQuery,
  PaymentRefund,
  PaymentVerify,
  PaystackInitialize,
  StudentDiscountCreate,
  StudentDiscountListQuery,
  StudentDiscountUpdate,
} from '~/shared/schemas'

type Params = Record<string, string | number | boolean | undefined>

export const financeApi = {
  // --- Fee structures ----------------------------------------------------
  listFeeStructures: (params?: Partial<FeeStructureListQuery>) =>
    api.get<{ data: FeeStructureDetail[] }>('/fee-structures', { params }),
  createFeeStructure: (body: FeeStructureCreate) =>
    api.post<FeeStructureDetail>('/fee-structures', body),
  getFeeStructure: (id: string) =>
    api.get<FeeStructureDetail>(`/fee-structures/${id}`),
  updateFeeStructure: (id: string, body: FeeStructureUpdate) =>
    api.put<FeeStructureDetail>(`/fee-structures/${id}`, body),
  approveFeeStructure: (id: string) =>
    api.post<FeeStructureDetail>(`/fee-structures/${id}/approve`),
  rejectFeeStructure: (id: string, reason: string) =>
    api.post<FeeStructureDetail>(`/fee-structures/${id}/reject`, { reason }),
  addFeeItem: (id: string, body: FeeItemUpsert) =>
    api.post<FeeStructureDetail>(`/fee-structures/${id}/items`, body),
  updateFeeItem: (
    id: string,
    itemId: string,
    body: FeeItemUpsert,
  ) =>
    api.put<FeeStructureDetail>(
      `/fee-structures/${id}/items/${itemId}`,
      body,
    ),
  deleteFeeItem: (id: string, itemId: string) =>
    api.del<{ message: string }>(
      `/fee-structures/${id}/items/${itemId}`,
    ),

  // --- Invoices ----------------------------------------------------------
  listInvoices: (params?: Partial<InvoiceListQuery>) =>
    api.get<{ data: InvoiceListItem[] }>('/invoices', { params }),
  getInvoice: (id: string) =>
    api.get<InvoiceDetail>(`/invoices/${id}`),
  createInvoice: (body: InvoiceCreate) =>
    api.post<InvoiceDetail>('/invoices', body),
  updateInvoice: (id: string, body: InvoiceUpdate) =>
    api.put<InvoiceDetail>(`/invoices/${id}`, body),
  issueInvoice: (id: string) =>
    api.post<InvoiceDetail>(`/invoices/${id}/issue`),
  voidInvoice: (id: string, reason: string) =>
    api.post<InvoiceVoidResult>(`/invoices/${id}/void`, { reason }),
  adjustInvoice: (id: string, body: InvoiceAdjustmentCreate) =>
    api.post<InvoiceAdjustmentResult>(`/invoices/${id}/adjustments`, body),

  // --- Instalment plans (§5.4 / §19) --------------------------------------
  listInvoiceInstalments: (id: string) =>
    api.get<InvoiceInstalment[]>(`/invoices/${id}/instalments`),
  generateInvoiceInstalments: (id: string, body: InstalmentPlanCreate) =>
    api.post<InvoiceInstalment[]>(`/invoices/${id}/instalments`, body),

  // --- Scholarships & discounts (§5.4 / §16.1) ---------------------------
  listDiscounts: (params?: Partial<StudentDiscountListQuery>) =>
    api.get<{ data: StudentDiscountWithStudent[]; total: number }>(
      '/finance/discounts',
      { params: params as Params },
    ),
  createDiscount: (body: StudentDiscountCreate) =>
    api.post<StudentDiscount>('/finance/discounts', body),
  updateDiscount: (id: string, body: StudentDiscountUpdate) =>
    api.put<StudentDiscount>(`/finance/discounts/${id}`, body),
  deleteDiscount: (id: string) =>
    api.del<{ ok: boolean }>(`/finance/discounts/${id}`),

  // --- Payments ----------------------------------------------------------
  listPayments: (params?: Partial<PaymentListQuery>) =>
    api.get<PaymentListResult>('/payments', { params }),
  getPayment: (id: string) =>
    api.get<PaymentDetail>(`/payments/${id}`),
  recordPayment: (body: PaymentCreate) =>
    api.post<PaymentDetail>('/payments', body),
  verifyPayment: (id: string, body: PaymentVerify = {}) =>
    api.post<PaymentDetail>(`/payments/${id}/verify`, body),
  refundPayment: (id: string, body: PaymentRefund = {}) =>
    api.post<PaymentRefundResult>(`/payments/${id}/refund`, body),
  getReceipt: (id: string) =>
    api.get<PaymentReceipt>(`/payments/${id}/receipt`),

  // --- Maker-checker approvals (§5.4 / §19.5) ------------------------------
  listApprovalRequests: (params?: Partial<FinanceApprovalRequestQuery>) =>
    api.get<{ data: FinanceApprovalRequest[]; total: number }>(
      '/finance/approval-requests',
      { params },
    ),
  getApprovalRequest: (id: string) =>
    api.get<FinanceApprovalRequest>(`/finance/approval-requests/${id}`),
  approveApprovalRequest: (id: string, body: FinanceApprovalApprove = {}) =>
    api.post<FinanceApprovalRequest>(
      `/finance/approval-requests/${id}/approve`,
      body,
    ),
  rejectApprovalRequest: (id: string, body: FinanceApprovalReject) =>
    api.post<FinanceApprovalRequest>(
      `/finance/approval-requests/${id}/reject`,
      body,
    ),

  // --- Paystack online checkout (Phase 15) --------------------------------
  getPaystackConfig: () =>
    api.get<PaystackConfigStatus>('/payments/paystack/config'),
  initializePaystack: (body: PaystackInitialize) =>
    api.post<PaystackInitializeResult>('/payments/paystack/initialize', body),
  verifyPaystack: (reference: string) =>
    api.post<PaystackVerifyResult>('/payments/paystack/verify', { reference }),

  // --- Bank transfer + QR (Phase 15) ----------------------------------------
  getOfficeBankDetails: () =>
    api.get<OfficeBankDetails>('/finance/bank-details'),
  officeQrUrl: () => '/api/v1/finance/office-qr.svg',
  invoiceQrUrl: (id: string) => `/api/v1/invoices/${id}/qr.svg`,

  // --- Reports -----------------------------------------------------------
  listOutstanding: (params?: Partial<OutstandingQuery>) =>
    api.get<Paginated<OutstandingRow>>('/finance/outstanding', {
      params: params as Params,
    }),
  summary: (params?: Partial<FinanceSummaryQuery>) =>
    api.get<FinanceSummary>('/finance/summary', { params }),
}
