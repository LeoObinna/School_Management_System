/**
 * Finance operations validation schemas (Phase 5).
 *
 * Covers refunds, vendors, expense categories, expenses, budgets,
 * manual bank reconciliation and payroll. Money stays INTEGER kobo on
 * the wire, matching the rest of the finance surface.
 */
import { z } from 'zod'
import {
  booleanParamSchema,
  dateStringSchema,
  koboSchema,
  paginationQuerySchema,
  uuidSchema,
} from './common'
import { PAYMENT_METHODS } from './finance'

const positiveKoboSchema = koboSchema.min(1).max(9_999_999_999)
const nonNegativeKoboSchema = koboSchema.max(9_999_999_999)

const REFUND_STATUSES = [
  'pending',
  'approved',
  'rejected',
  'processed',
  'cancelled',
] as const

const EXPENSE_STATUSES = [
  'draft',
  'submitted',
  'approved',
  'rejected',
  'paid',
  'void',
] as const

const BUDGET_STATUSES = [
  'draft',
  'submitted',
  'approved',
  'rejected',
  'locked',
] as const

const PAYROLL_RUN_STATUSES = [
  'draft',
  'submitted',
  'approved',
  'paid',
  'cancelled',
] as const

const BANK_LINE_STATUSES = ['unmatched', 'matched', 'ignored'] as const

const SALARY_COMPONENT_TYPES = ['earning', 'deduction'] as const

// ---------------------------------------------------------------------------
// Refunds (maker-checker through the shared approval service)
// ---------------------------------------------------------------------------
export const refundCreateSchema = z.object({
  // Omit to refund the whole payment.
  amountKobo: positiveKoboSchema.optional(),
  reason: z.string().trim().min(1).max(2000),
})
export type RefundCreate = z.infer<typeof refundCreateSchema>

export const refundListQuerySchema = paginationQuerySchema.extend({
  status: z.enum(REFUND_STATUSES).optional(),
  paymentId: uuidSchema.optional(),
})
export type RefundListQuery = z.infer<typeof refundListQuerySchema>

export const refundRejectSchema = z.object({
  reason: z.string().trim().min(1).max(2000),
})
export type RefundReject = z.infer<typeof refundRejectSchema>

// ---------------------------------------------------------------------------
// Debtors ageing
// ---------------------------------------------------------------------------
export const ageingQuerySchema = z.object({
  sessionId: uuidSchema.optional(),
  termId: uuidSchema.optional(),
  asOf: dateStringSchema.optional(),
})
export type AgeingQuery = z.infer<typeof ageingQuerySchema>

// ---------------------------------------------------------------------------
// Ledger reads
// ---------------------------------------------------------------------------
export const ledgerEntryQuerySchema = z.object({
  accountId: z.string().trim().max(100).optional(),
  from: dateStringSchema.optional(),
  to: dateStringSchema.optional(),
})
export type LedgerEntryQuery = z.infer<typeof ledgerEntryQuerySchema>

// ---------------------------------------------------------------------------
// Vendors
// ---------------------------------------------------------------------------
const vendorBaseSchema = z.object({
  name: z.string().trim().min(1).max(160),
  contactName: z.string().trim().max(160).nullable().optional(),
  email: z.string().trim().toLowerCase().email().max(255).nullable().optional(),
  phone: z.string().trim().max(50).nullable().optional(),
  address: z.string().trim().max(500).nullable().optional(),
  notes: z.string().trim().max(2000).nullable().optional(),
  isActive: z.coerce.boolean().optional(),
})

export const vendorCreateSchema = vendorBaseSchema
export type VendorCreate = z.infer<typeof vendorCreateSchema>

export const vendorUpdateSchema = vendorBaseSchema
  .partial()
  .refine((d) => Object.keys(d).length > 0, {
    message: 'At least one field must be provided.',
  })
export type VendorUpdate = z.infer<typeof vendorUpdateSchema>

export const vendorListQuerySchema = paginationQuerySchema.extend({
  isActive: booleanParamSchema,
})
export type VendorListQuery = z.infer<typeof vendorListQuerySchema>

// ---------------------------------------------------------------------------
// Expense categories
// ---------------------------------------------------------------------------
export const expenseCategoryCreateSchema = z.object({
  name: z.string().trim().min(1).max(160),
  description: z.string().trim().max(2000).nullable().optional(),
  isActive: z.coerce.boolean().optional(),
})
export type ExpenseCategoryCreate = z.infer<
  typeof expenseCategoryCreateSchema
>

export const expenseCategoryUpdateSchema = expenseCategoryCreateSchema
  .partial()
  .refine((d) => Object.keys(d).length > 0, {
    message: 'At least one field must be provided.',
  })
export type ExpenseCategoryUpdate = z.infer<
  typeof expenseCategoryUpdateSchema
>

// ---------------------------------------------------------------------------
// Expenses
// ---------------------------------------------------------------------------
const expenseBaseSchema = z.object({
  vendorId: uuidSchema.nullable().optional(),
  categoryId: uuidSchema.nullable().optional(),
  expenseDate: dateStringSchema,
  description: z.string().trim().min(1).max(500),
  amountKobo: positiveKoboSchema,
  notes: z.string().trim().max(2000).nullable().optional(),
})

export const expenseCreateSchema = expenseBaseSchema
export type ExpenseCreate = z.infer<typeof expenseCreateSchema>

export const expenseUpdateSchema = expenseBaseSchema
  .partial()
  .refine((d) => Object.keys(d).length > 0, {
    message: 'At least one field must be provided.',
  })
export type ExpenseUpdate = z.infer<typeof expenseUpdateSchema>

export const expenseListQuerySchema = paginationQuerySchema.extend({
  status: z.enum(EXPENSE_STATUSES).optional(),
  vendorId: uuidSchema.optional(),
  categoryId: uuidSchema.optional(),
  dateFrom: dateStringSchema.optional(),
  dateTo: dateStringSchema.optional(),
})
export type ExpenseListQuery = z.infer<typeof expenseListQuerySchema>

export const expenseRejectSchema = z.object({
  reason: z.string().trim().min(1).max(2000),
})
export type ExpenseReject = z.infer<typeof expenseRejectSchema>

export const expensePaySchema = z.object({
  method: z.enum(PAYMENT_METHODS),
  paymentReference: z.string().trim().max(255).nullable().optional(),
  paidAt: dateStringSchema.optional(),
})
export type ExpensePay = z.infer<typeof expensePaySchema>

// ---------------------------------------------------------------------------
// Budgets
// ---------------------------------------------------------------------------
export const budgetLineInputSchema = z.object({
  categoryId: uuidSchema.nullable().optional(),
  description: z.string().trim().min(1).max(255),
  plannedKobo: nonNegativeKoboSchema,
})
export type BudgetLineInput = z.infer<typeof budgetLineInputSchema>

export const budgetCreateSchema = z.object({
  sessionId: uuidSchema,
  name: z.string().trim().min(1).max(160),
  notes: z.string().trim().max(2000).nullable().optional(),
  lines: z.array(budgetLineInputSchema).min(1).max(100),
})
export type BudgetCreate = z.infer<typeof budgetCreateSchema>

export const budgetUpdateSchema = z
  .object({
    name: z.string().trim().min(1).max(160).optional(),
    notes: z.string().trim().max(2000).nullable().optional(),
    lines: z.array(budgetLineInputSchema).min(1).max(100).optional(),
  })
  .refine((d) => Object.keys(d).length > 0, {
    message: 'At least one field must be provided.',
  })
export type BudgetUpdate = z.infer<typeof budgetUpdateSchema>

export const budgetListQuerySchema = paginationQuerySchema.extend({
  sessionId: uuidSchema.optional(),
  status: z.enum(BUDGET_STATUSES).optional(),
})
export type BudgetListQuery = z.infer<typeof budgetListQuerySchema>

export const budgetRejectSchema = z.object({
  reason: z.string().trim().min(1).max(2000),
})
export type BudgetReject = z.infer<typeof budgetRejectSchema>

// ---------------------------------------------------------------------------
// Bank accounts, statements and manual matching
// ---------------------------------------------------------------------------
export const bankAccountCreateSchema = z.object({
  name: z.string().trim().min(1).max(160),
  bankName: z.string().trim().min(1).max(160),
  accountNumber: z.string().trim().min(4).max(40),
  // Chart-of-accounts ids are deterministic (`ledger-account-1010`),
  // not UUIDs.
  ledgerAccountId: z.string().trim().min(1).max(100).nullable().optional(),
  isActive: z.coerce.boolean().optional(),
})
export type BankAccountCreate = z.infer<typeof bankAccountCreateSchema>

export const bankAccountUpdateSchema = bankAccountCreateSchema
  .partial()
  .refine((d) => Object.keys(d).length > 0, {
    message: 'At least one field must be provided.',
  })
export type BankAccountUpdate = z.infer<typeof bankAccountUpdateSchema>

export const bankStatementCreateSchema = z
  .object({
    bankAccountId: uuidSchema,
    periodStart: dateStringSchema,
    periodEnd: dateStringSchema,
    openingBalanceKobo: nonNegativeKoboSchema,
    closingBalanceKobo: nonNegativeKoboSchema,
    notes: z.string().trim().max(2000).nullable().optional(),
  })
  .refine((d) => d.periodStart <= d.periodEnd, {
    message: 'The period start must not be after the period end.',
    path: ['periodStart'],
  })
export type BankStatementCreate = z.infer<typeof bankStatementCreateSchema>

export const bankStatementListQuerySchema = paginationQuerySchema.extend({
  bankAccountId: uuidSchema.optional(),
  status: z.enum(['open', 'closed']).optional(),
})
export type BankStatementListQuery = z.infer<
  typeof bankStatementListQuerySchema
>

export const bankLineCreateSchema = z.object({
  lineDate: dateStringSchema,
  description: z.string().trim().min(1).max(500),
  // Signed kobo: positive money in, negative money out.
  amountKobo: z.number().int().min(-9_999_999_999).max(9_999_999_999),
  reference: z.string().trim().max(255).nullable().optional(),
})
export type BankLineCreate = z.infer<typeof bankLineCreateSchema>

export const bankLineListQuerySchema = paginationQuerySchema.extend({
  status: z.enum(BANK_LINE_STATUSES).optional(),
})
export type BankLineListQuery = z.infer<typeof bankLineListQuerySchema>

export const bankMatchSchema = z
  .object({
    paymentId: uuidSchema.optional(),
    expenseId: uuidSchema.optional(),
  })
  .refine((d) => Boolean(d.paymentId) !== Boolean(d.expenseId), {
    message: 'Match a statement line to exactly one payment or expense.',
  })
export type BankMatch = z.infer<typeof bankMatchSchema>

// ---------------------------------------------------------------------------
// Payroll
// ---------------------------------------------------------------------------
export const salaryComponentCreateSchema = z.object({
  name: z.string().trim().min(1).max(160),
  type: z.enum(SALARY_COMPONENT_TYPES),
  amountKobo: positiveKoboSchema,
  isActive: z.coerce.boolean().optional(),
  description: z.string().trim().max(500).nullable().optional(),
})
export type SalaryComponentCreate = z.infer<
  typeof salaryComponentCreateSchema
>

export const salaryComponentUpdateSchema = salaryComponentCreateSchema
  .partial()
  .refine((d) => Object.keys(d).length > 0, {
    message: 'At least one field must be provided.',
  })
export type SalaryComponentUpdate = z.infer<
  typeof salaryComponentUpdateSchema
>

const staffSalaryBaseSchema = z.object({
  staffProfileId: uuidSchema,
  baseSalaryKobo: positiveKoboSchema,
  effectiveFrom: dateStringSchema,
  effectiveTo: dateStringSchema.nullable().optional(),
  isActive: z.coerce.boolean().optional(),
  notes: z.string().trim().max(500).nullable().optional(),
})

export const staffSalaryCreateSchema = staffSalaryBaseSchema.refine(
  (d) => !d.effectiveTo || d.effectiveFrom <= d.effectiveTo,
  {
    message: 'The effective-from date must not be after effective-to.',
    path: ['effectiveFrom'],
  },
)
export type StaffSalaryCreate = z.infer<typeof staffSalaryCreateSchema>

export const staffSalaryUpdateSchema = staffSalaryBaseSchema
  .partial()
  .refine((d) => Object.keys(d).length > 0, {
    message: 'At least one field must be provided.',
  })
export type StaffSalaryUpdate = z.infer<typeof staffSalaryUpdateSchema>

export const staffSalaryListQuerySchema = paginationQuerySchema.extend({
  staffProfileId: uuidSchema.optional(),
  isActive: booleanParamSchema,
})
export type StaffSalaryListQuery = z.infer<typeof staffSalaryListQuerySchema>

export const payrollRunCreateSchema = z.object({
  periodMonth: z
    .string()
    .regex(/^\d{4}-(0[1-9]|1[0-2])$/, 'Expected a YYYY-MM payroll period'),
  sessionId: uuidSchema.nullable().optional(),
  notes: z.string().trim().max(2000).nullable().optional(),
})
export type PayrollRunCreate = z.infer<typeof payrollRunCreateSchema>

export const payrollRunListQuerySchema = paginationQuerySchema.extend({
  status: z.enum(PAYROLL_RUN_STATUSES).optional(),
  periodMonth: z.string().trim().max(7).optional(),
})
export type PayrollRunListQuery = z.infer<typeof payrollRunListQuerySchema>

export const payrollPaySchema = z.object({
  method: z.enum(PAYMENT_METHODS),
})
export type PayrollPay = z.infer<typeof payrollPaySchema>

export const payslipListQuerySchema = paginationQuerySchema.extend({
  runId: uuidSchema.optional(),
  staffProfileId: uuidSchema.optional(),
})
export type PayslipListQuery = z.infer<typeof payslipListQuerySchema>
