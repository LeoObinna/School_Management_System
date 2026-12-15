/**
 * Finance operations API client (Phase 5): refunds, ageing, vendors,
 * expenses, budgets, manual reconciliation and payroll.
 *
 * Centralized like `services/finance.ts` — pages never call $fetch.
 */
import { api } from './api'
import type {
  AgeingReport,
  BankAccount,
  BankImportResult,
  BankStatement,
  Budget,
  BudgetVarianceReport,
  Expense,
  ExpenseCategory,
  LedgerAccount,
  LedgerEntryRow,
  PayrollGateReconciliation,
  PayrollRun,
  PaymentRefundRequest,
  Payslip,
  ReconciliationSummary,
  SalaryComponent,
  StaffSalary,
  TrialBalance,
  Vendor,
} from '~/shared/types'
import type {
  AgeingQuery,
  BankAccountCreate,
  BankLineCreate,
  BankMatch,
  BankStatementCreate,
  BankStatementListQuery,
  BudgetCreate,
  BudgetListQuery,
  BudgetUpdate,
  ExpenseCategoryCreate,
  ExpenseCreate,
  ExpenseListQuery,
  ExpensePay,
  ExpenseUpdate,
  PayrollPay,
  PayrollRunCreate,
  PayrollRunListQuery,
  PayslipListQuery,
  RefundCreate,
  RefundListQuery,
  SalaryComponentCreate,
  SalaryComponentUpdate,
  StaffSalaryCreate,
  StaffSalaryListQuery,
  StaffSalaryUpdate,
  VendorCreate,
  VendorListQuery,
  VendorUpdate,
} from '~/shared/schemas'

type Params = Record<string, string | number | boolean | undefined>

export interface RefundListResult {
  data: PaymentRefundRequest[]
  total: number
}

export interface RefundRequestResult {
  requiresApproval: boolean
  refund: PaymentRefundRequest
}

export const financeOpsApi = {
  // --- Refunds -----------------------------------------------------------
  listRefunds: (params?: Partial<RefundListQuery>) =>
    api.get<RefundListResult>('/finance/refunds', { params }),
  getRefund: (id: string) =>
    api.get<PaymentRefundRequest>(`/finance/refunds/${id}`),
  requestRefund: (paymentId: string, body: RefundCreate) =>
    api.post<RefundRequestResult>(
      `/finance/payments/${paymentId}/refunds`,
      body,
    ),

  // --- Ageing and ledger --------------------------------------------------
  ageing: (params?: Partial<AgeingQuery>) =>
    api.get<AgeingReport>('/finance/ageing', { params }),
  ledgerAccounts: () =>
    api.get<LedgerAccount[]>('/finance/ledger/accounts'),
  trialBalance: () =>
    api.get<TrialBalance>('/finance/ledger/trial-balance'),
  ledgerEntries: (params?: Params) =>
    api.get<{ data: LedgerEntryRow[] }>('/finance/ledger/entries', {
      params,
    }),

  // --- Vendors ------------------------------------------------------------
  listVendors: (params?: Partial<VendorListQuery>) =>
    api.get<{ data: Vendor[]; total: number }>('/finance/vendors', { params }),
  createVendor: (body: VendorCreate) =>
    api.post<Vendor>('/finance/vendors', body),
  updateVendor: (id: string, body: VendorUpdate) =>
    api.put<Vendor>(`/finance/vendors/${id}`, body),

  // --- Expense categories -------------------------------------------------
  listExpenseCategories: () =>
    api.get<ExpenseCategory[]>('/finance/expense-categories'),
  createExpenseCategory: (body: ExpenseCategoryCreate) =>
    api.post<ExpenseCategory>('/finance/expense-categories', body),

  // --- Expenses -----------------------------------------------------------
  listExpenses: (params?: Partial<ExpenseListQuery>) =>
    api.get<{ data: Expense[]; total: number }>('/finance/expenses', {
      params,
    }),
  getExpense: (id: string) => api.get<Expense>(`/finance/expenses/${id}`),
  createExpense: (body: ExpenseCreate) =>
    api.post<Expense>('/finance/expenses', body),
  updateExpense: (id: string, body: ExpenseUpdate) =>
    api.put<Expense>(`/finance/expenses/${id}`, body),
  submitExpense: (id: string) =>
    api.post<Expense>(`/finance/expenses/${id}/submit`),
  payExpense: (id: string, body: ExpensePay) =>
    api.post<Expense>(`/finance/expenses/${id}/pay`, body),
  voidExpense: (id: string) =>
    api.post<Expense>(`/finance/expenses/${id}/void`),

  // --- Budgets ------------------------------------------------------------
  listBudgets: (params?: Partial<BudgetListQuery>) =>
    api.get<{ data: Budget[]; total: number }>('/finance/budgets', {
      params,
    }),
  getBudget: (id: string) => api.get<Budget>(`/finance/budgets/${id}`),
  createBudget: (body: BudgetCreate) =>
    api.post<Budget>('/finance/budgets', body),
  updateBudget: (id: string, body: BudgetUpdate) =>
    api.put<Budget>(`/finance/budgets/${id}`, body),
  submitBudget: (id: string) =>
    api.post<Budget>(`/finance/budgets/${id}/submit`),
  budgetVariance: (id: string) =>
    api.get<BudgetVarianceReport>(`/finance/budgets/${id}/variance`),

  // --- Manual bank reconciliation ----------------------------------------
  listBankAccounts: () =>
    api.get<BankAccount[]>('/finance/bank-accounts'),
  createBankAccount: (body: BankAccountCreate) =>
    api.post<BankAccount>('/finance/bank-accounts', body),
  listBankStatements: (params?: Partial<BankStatementListQuery>) =>
    api.get<{ data: BankStatement[]; total: number }>(
      '/finance/bank-statements',
      { params },
    ),
  createBankStatement: (body: BankStatementCreate) =>
    api.post<BankStatement>('/finance/bank-statements', body),
  getReconciliation: (statementId: string) =>
    api.get<ReconciliationSummary>(`/finance/bank-statements/${statementId}`),
  addBankLine: (statementId: string, body: BankLineCreate) =>
    api.post<ReconciliationSummary['lines'][number]>(
      `/finance/bank-statements/${statementId}/lines`,
      body,
    ),
  matchBankLine: (lineId: string, body: BankMatch) =>
    api.post<ReconciliationSummary>(
      `/finance/bank-lines/${lineId}/match`,
      body,
    ),
  unmatchBankLine: (lineId: string) =>
    api.post<ReconciliationSummary>(`/finance/bank-lines/${lineId}/unmatch`),
  closeBankStatement: (statementId: string) =>
    api.post<ReconciliationSummary>(
      `/finance/bank-statements/${statementId}/close`,
    ),
  importBankStatement: (statementId: string, csv: string) =>
    api.post<BankImportResult>(
      `/finance/bank-statements/${statementId}/import`,
      { csv },
    ),
}

export const payrollApi = {
  listComponents: () =>
    api.get<SalaryComponent[]>('/payroll/components'),
  createComponent: (body: SalaryComponentCreate) =>
    api.post<SalaryComponent>('/payroll/components', body),
  updateComponent: (id: string, body: SalaryComponentUpdate) =>
    api.put<SalaryComponent>(`/payroll/components/${id}`, body),

  listSalaries: (params?: Partial<StaffSalaryListQuery>) =>
    api.get<{ data: StaffSalary[]; total: number }>('/payroll/salaries', {
      params,
    }),
  createSalary: (body: StaffSalaryCreate) =>
    api.post<StaffSalary>('/payroll/salaries', body),
  updateSalary: (id: string, body: StaffSalaryUpdate) =>
    api.put<StaffSalary>(`/payroll/salaries/${id}`, body),

  listRuns: (params?: Partial<PayrollRunListQuery>) =>
    api.get<{ data: PayrollRun[]; total: number }>('/payroll/runs', {
      params,
    }),
  getRun: (id: string) => api.get<PayrollRun>(`/payroll/runs/${id}`),
  gateReconciliation: (id: string) =>
    api.get<PayrollGateReconciliation>(`/payroll/runs/${id}/gate-reconciliation`),
  createRun: (body: PayrollRunCreate) =>
    api.post<PayrollRun>('/payroll/runs', body),
  submitRun: (id: string) => api.post<PayrollRun>(`/payroll/runs/${id}/submit`),
  payRun: (id: string, body: PayrollPay) =>
    api.post<PayrollRun>(`/payroll/runs/${id}/pay`, body),

  listPayslips: (params?: Partial<PayslipListQuery>) =>
    api.get<{ data: Payslip[]; total: number }>('/payroll/payslips', {
      params,
    }),
  getPayslip: (id: string) => api.get<Payslip>(`/payroll/payslips/${id}`),
}
