/**
 * Finance validation schemas (README §19, D1 Phase 4b).
 *
 * Money is INTEGER kobo (₦1 = 100 kobo) on D1/SQLite. Schemas
 * validate the integer kobo transport shape; no string parsing
 * happens server-side (the UI converts naira input → kobo before
 * posting via `parseNairaToKobo`).
 */
import { z } from 'zod'
import {
  booleanParamSchema,
  dateStringSchema,
  koboSchema,
  paginationQuerySchema,
  uuidSchema,
} from './common'

export const INVOICE_STATUSES = [
  'draft',
  'issued',
  'partially_paid',
  'paid',
  'overdue',
  'void',
] as const

export const PAYMENT_STATUSES = [
  'pending',
  'verified',
  'failed',
  'refunded',
] as const

export const PAYMENT_METHODS = [
  'cash',
  'bank_transfer',
  'card',
  'online_gateway',
  'cheque',
  'other',
] as const

// Non-negative / positive integer kobo (₦1 = 100 kobo). Capped at
// ₦99,999,999.99 (9,999,999,999 kobo) — well beyond any school fee.
const nonNegativeKoboSchema = koboSchema.max(9_999_999_999)
const positiveKoboSchema = koboSchema.min(1).max(9_999_999_999)

// ---------------------------------------------------------------------------
// Fee structures + items
// ---------------------------------------------------------------------------
export const feeItemInputSchema = z.object({
  name: z.string().trim().min(1).max(150),
  description: z.string().trim().max(2000).nullable().optional(),
  amount: positiveKoboSchema,
  isOptional: z.boolean().optional(),
  dueDate: dateStringSchema.nullable().optional(),
  // The bill row this item is charged under (Phase 3b).
  feeHeadId: uuidSchema.nullable().optional(),
})
export type FeeItemInput = z.infer<typeof feeItemInputSchema>

const feeStructureBaseSchema = z.object({
  sessionId: uuidSchema,
  classId: uuidSchema.nullable().optional(),
  // Null: charged every term. Set: charged only in that term.
  termId: uuidSchema.nullable().optional(),
  name: z.string().trim().min(1).max(150),
  description: z.string().trim().max(2000).nullable().optional(),
  isActive: z.boolean().optional(),
  items: z.array(feeItemInputSchema).min(1).max(100),
})

export const feeStructureCreateSchema = feeStructureBaseSchema
export type FeeStructureCreate = z.infer<typeof feeStructureCreateSchema>

export const feeStructureUpdateSchema = feeStructureBaseSchema
  .partial()
  .extend({
    items: z.array(feeItemInputSchema).min(1).max(100).optional(),
  })
  .refine((d) => Object.keys(d).length > 0, {
    message: 'At least one field must be provided.',
  })
export type FeeStructureUpdate = z.infer<typeof feeStructureUpdateSchema>

export const FEE_STRUCTURE_APPROVAL_STATUSES = [
  'draft',
  'pending',
  'approved',
  'rejected',
] as const

export const FINANCE_APPROVAL_TYPES = [
  'payment_refund',
  'invoice_adjustment',
  'invoice_void',
] as const

export const FINANCE_APPROVAL_STATUSES = [
  'pending',
  'approved',
  'rejected',
  'cancelled',
] as const

export const feeStructureListQuerySchema = paginationQuerySchema.extend({
  sessionId: uuidSchema.optional(),
  classId: uuidSchema.optional(),
  isActive: booleanParamSchema,
  approvalStatus: z.enum(FEE_STRUCTURE_APPROVAL_STATUSES).optional(),
})
export type FeeStructureListQuery = z.infer<
  typeof feeStructureListQuerySchema
>

// Standalone item upsert for POST /fee-structures/:id/items.
export const feeItemUpsertSchema = feeItemInputSchema
export type FeeItemUpsert = z.infer<typeof feeItemUpsertSchema>

// Owner approval (requirements §6.5).
export const feeStructureApproveSchema = z.object({}).default({})
export type FeeStructureApprove = z.infer<typeof feeStructureApproveSchema>

export const feeStructureRejectSchema = z.object({
  reason: z.string().trim().min(1).max(2000),
})
export type FeeStructureReject = z.infer<typeof feeStructureRejectSchema>

// ---------------------------------------------------------------------------
// Invoices
// ---------------------------------------------------------------------------
export const manualInvoiceItemSchema = z.object({
  feeItemId: uuidSchema.optional(),
  feeHeadId: uuidSchema.nullable().optional(),
  description: z.string().trim().min(1).max(255),
  quantity: z.coerce.number().int().min(1).max(9999).optional(),
  unitAmount: positiveKoboSchema,
})
export type ManualInvoiceItem = z.infer<typeof manualInvoiceItemSchema>

export const invoiceCreateSchema = z
  .object({
    studentId: uuidSchema,
    sessionId: uuidSchema,
    termId: uuidSchema.nullable().optional(),
    issueDate: dateStringSchema,
    dueDate: dateStringSchema.nullable().optional(),
    notes: z.string().trim().max(5000).nullable().optional(),
    discount: nonNegativeKoboSchema.optional(),
    tax: nonNegativeKoboSchema.optional(),
    // Materialize from a fee structure (optional items selection;
    // optional fee items are excluded unless explicitly selected).
    feeStructureId: uuidSchema.optional(),
    feeItemIds: z.array(uuidSchema).max(100).optional(),
    // Or fully manual line items.
    items: z.array(manualInvoiceItemSchema).min(1).max(100).optional(),
  })
  .refine((d) => Boolean(d.feeStructureId) || (d.items && d.items.length), {
    message: 'Provide either feeStructureId or at least one item.',
    path: ['items'],
  })
export type InvoiceCreate = z.infer<typeof invoiceCreateSchema>

// Draft invoices may be edited before issuing.
export const invoiceUpdateSchema = z
  .object({
    termId: uuidSchema.nullable().optional(),
    issueDate: dateStringSchema.optional(),
    dueDate: dateStringSchema.nullable().optional(),
    notes: z.string().trim().max(5000).nullable().optional(),
    discount: nonNegativeKoboSchema.optional(),
    tax: nonNegativeKoboSchema.optional(),
    items: z.array(manualInvoiceItemSchema).min(1).max(100).optional(),
  })
  .refine((d) => Object.keys(d).length > 0, {
    message: 'At least one field must be provided.',
  })
export type InvoiceUpdate = z.infer<typeof invoiceUpdateSchema>

// ---------------------------------------------------------------------------
// Termly billing (Phase 3)
// ---------------------------------------------------------------------------
export const INVOICE_KINDS = ['manual', 'term_fees', 'charge', 'opening_balance'] as const

const billingRunBaseSchema = z.object({
  sessionId: uuidSchema,
  termId: uuidSchema,
  // Empty or missing: every class with active enrolments.
  classIds: z.array(uuidSchema).max(100).optional(),
  issueDate: dateStringSchema,
  dueDate: dateStringSchema.nullable().optional(),
  // Issue straight away (posts the receivable) or leave as drafts.
  issue: z.boolean().optional(),
  // Preview only: report what would be billed, write nothing.
  dryRun: z.boolean().optional(),
})

export const termBillingRunSchema = billingRunBaseSchema
export type TermBillingRun = z.infer<typeof termBillingRunSchema>

export const chargeRunSchema = billingRunBaseSchema
  .extend({
    termId: uuidSchema.nullable().optional(),
    studentIds: z.array(uuidSchema).max(500).optional(),
    kind: z.enum(['charge', 'opening_balance']).optional(),
    // The bill row the charge prints under (e.g. Excursion, PTA Levy).
    feeHeadId: uuidSchema.nullable().optional(),
    description: z.string().trim().min(1).max(255),
    unitAmount: positiveKoboSchema,
    quantity: z.coerce.number().int().min(1).max(999).optional(),
  })
  .refine((d) => (d.studentIds?.length ?? 0) > 0 || (d.classIds?.length ?? 0) > 0, {
    message: 'Choose at least one class or pupil.',
    path: ['classIds'],
  })
export type ChargeRun = z.infer<typeof chargeRunSchema>

// ---------------------------------------------------------------------------
// Fee heads: the unified bill's rows (Phase 3b)
// ---------------------------------------------------------------------------
export const FEE_HEAD_SECTIONS = ['termly', 'annual', 'one_off', 'other'] as const
export const FEE_HEAD_PRICING = ['structure', 'option'] as const

const feeHeadBaseSchema = z.object({
  name: z.string().trim().min(1).max(150),
  section: z.enum(FEE_HEAD_SECTIONS),
  discountable: z.boolean().optional(),
  pricing: z.enum(FEE_HEAD_PRICING).optional(),
  defaultQuantity: z.coerce.number().int().min(1).max(99).optional(),
  sortOrder: z.coerce.number().int().min(0).max(100000).optional(),
})
export const feeHeadCreateSchema = feeHeadBaseSchema
export type FeeHeadCreate = z.infer<typeof feeHeadCreateSchema>

export const feeHeadUpdateSchema = feeHeadBaseSchema
  .partial()
  .extend({ isActive: z.boolean().optional() })
  .refine((d) => Object.keys(d).length > 0, { message: 'At least one field must be provided.' })
export type FeeHeadUpdate = z.infer<typeof feeHeadUpdateSchema>

const feeHeadOptionBaseSchema = z.object({
  label: z.string().trim().min(1).max(120),
  amount: positiveKoboSchema,
  sortOrder: z.coerce.number().int().min(0).max(100000).optional(),
})
export const feeHeadOptionCreateSchema = feeHeadOptionBaseSchema
export type FeeHeadOptionCreate = z.infer<typeof feeHeadOptionCreateSchema>

export const feeHeadOptionUpdateSchema = feeHeadOptionBaseSchema
  .partial()
  .extend({ isActive: z.boolean().optional() })
  .refine((d) => Object.keys(d).length > 0, { message: 'At least one field must be provided.' })
export type FeeHeadOptionUpdate = z.infer<typeof feeHeadOptionUpdateSchema>

/** A pupil's size or service: one per head (saving again replaces it). */
export const studentFeeSelectionSchema = z.object({
  feeHeadId: uuidSchema,
  optionId: uuidSchema,
  quantity: z.coerce.number().int().min(1).max(99).optional(),
  notes: z.string().trim().max(500).nullable().optional(),
})
export type StudentFeeSelectionInput = z.infer<typeof studentFeeSelectionSchema>

export const studentExtrasBillSchema = z.object({
  sessionId: uuidSchema,
  termId: uuidSchema,
  issueDate: dateStringSchema,
  dueDate: dateStringSchema.nullable().optional(),
  issue: z.boolean().optional(),
  dryRun: z.boolean().optional(),
})
export type StudentExtrasBill = z.infer<typeof studentExtrasBillSchema>

export const familyStatementQuerySchema = z.object({
  sessionId: uuidSchema.optional(),
  termId: uuidSchema.optional(),
})
export type FamilyStatementQuery = z.infer<typeof familyStatementQuerySchema>

export const familyPaymentSchema = z.object({
  amount: positiveKoboSchema,
  method: z.enum(PAYMENT_METHODS),
  paidAt: z.string().datetime().nullable().optional(),
  providerReference: z.string().trim().max(255).nullable().optional(),
  notes: z.string().trim().max(2000).nullable().optional(),
  verifyImmediately: z.boolean().optional(),
})
export type FamilyPayment = z.infer<typeof familyPaymentSchema>

export const invoiceListQuerySchema = paginationQuerySchema.extend({
  studentId: uuidSchema.optional(),
  sessionId: uuidSchema.optional(),
  termId: uuidSchema.optional(),
  status: z.enum(INVOICE_STATUSES).optional(),
})
export type InvoiceListQuery = z.infer<typeof invoiceListQuerySchema>

// ---------------------------------------------------------------------------
// Payments
// ---------------------------------------------------------------------------
export const paymentCreateSchema = z.object({
  invoiceId: uuidSchema,
  amount: positiveKoboSchema,
  method: z.enum(PAYMENT_METHODS),
  notes: z.string().trim().max(2000).nullable().optional(),
  paidAt: z.string().datetime().nullable().optional(),
  providerReference: z.string().trim().max(255).nullable().optional(),
  // Staff with payments.verify may record-and-verify cash in one step.
  verifyImmediately: z.boolean().optional(),
})
export type PaymentCreate = z.infer<typeof paymentCreateSchema>

export const paymentVerifySchema = z.object({
  providerReference: z.string().trim().max(255).nullable().optional(),
  notes: z.string().trim().max(2000).nullable().optional(),
})
export type PaymentVerify = z.infer<typeof paymentVerifySchema>

export const paymentRefundSchema = z.object({
  notes: z.string().trim().max(2000).nullable().optional(),
  // Reason shown to the second approver when the refund is large.
  reason: z.string().trim().max(2000).optional(),
})
export type PaymentRefund = z.infer<typeof paymentRefundSchema>

// Invoice write-off / correction (maker-checker when above the threshold).
export const invoiceAdjustmentCreateSchema = z.object({
  amount: positiveKoboSchema,
  reason: z.string().trim().min(1).max(2000),
})
export type InvoiceAdjustmentCreate = z.infer<
  typeof invoiceAdjustmentCreateSchema
>

/** Body for POST /invoices/{id}/void: every void says why. */
export const invoiceVoidSchema = z.object({
  reason: z.string().trim().min(3, 'Say why this bill is being voided.').max(2000),
})
export type InvoiceVoid = z.infer<typeof invoiceVoidSchema>

// --- Maker-checker approvals (§5.4 / §19.5) --------------------------------
export const financeApprovalRequestQuerySchema = paginationQuerySchema.extend({
  type: z.enum(FINANCE_APPROVAL_TYPES).optional(),
  status: z.enum(FINANCE_APPROVAL_STATUSES).optional(),
  paymentId: uuidSchema.optional(),
  invoiceId: uuidSchema.optional(),
})
export type FinanceApprovalRequestQuery = z.infer<
  typeof financeApprovalRequestQuerySchema
>

export const financeApprovalApproveSchema = z.object({
  notes: z.string().trim().max(2000).nullable().optional(),
})
export type FinanceApprovalApprove = z.infer<
  typeof financeApprovalApproveSchema
>

export const financeApprovalRejectSchema = z.object({
  reason: z.string().trim().min(1).max(2000),
})
export type FinanceApprovalReject = z.infer<
  typeof financeApprovalRejectSchema
>

// ---------------------------------------------------------------------------
// Paystack online checkout (Phase 15)
// ---------------------------------------------------------------------------
// Paystack's platform minimum charge is ₦50 (5,000 kobo).
export const paystackInitializeSchema = z.object({
  invoiceId: uuidSchema,
  amount: positiveKoboSchema.min(
    5_000,
    'The minimum online payment is ₦50.',
  ),
})
export type PaystackInitialize = z.infer<typeof paystackInitializeSchema>

export const paystackVerifySchema = z.object({
  reference: z.string().trim().min(8).max(100),
})
export type PaystackVerify = z.infer<typeof paystackVerifySchema>

export const paymentListQuerySchema = paginationQuerySchema.extend({
  invoiceId: uuidSchema.optional(),
  studentId: uuidSchema.optional(),
  sessionId: uuidSchema.optional(),
  method: z.enum(PAYMENT_METHODS).optional(),
  status: z.enum(PAYMENT_STATUSES).optional(),
  dateFrom: dateStringSchema.optional(),
  dateTo: dateStringSchema.optional(),
})
export type PaymentListQuery = z.infer<typeof paymentListQuerySchema>

// ---------------------------------------------------------------------------
// Finance reports
// ---------------------------------------------------------------------------
export const outstandingQuerySchema = paginationQuerySchema.extend({
  sessionId: uuidSchema.optional(),
  termId: uuidSchema.optional(),
  classId: uuidSchema.optional(),
  studentId: uuidSchema.optional(),
  overdueOnly: z.enum(['true', 'false']).optional(),
})
export type OutstandingQuery = z.infer<typeof outstandingQuerySchema>

export const financeSummaryQuerySchema = z.object({
  sessionId: uuidSchema.optional(),
  termId: uuidSchema.optional(),
})
export type FinanceSummaryQuery = z.infer<typeof financeSummaryQuerySchema>

// ---------------------------------------------------------------------------
// Scholarships & student discounts (requirements §5.4 / §16.1)
// ---------------------------------------------------------------------------
export const STUDENT_DISCOUNT_TYPES = [
  'scholarship',
  'sibling',
  'staff',
  'other',
] as const

/**
 * A discount is EITHER a fixed kobo amount OR a percentage (basis
 * points, 1–10000). The service enforces exactly-one; the schema makes
 * both individually optional and relies on a refine to reject both-set
 * or neither-set.
 */
export const studentDiscountCreateSchema = z
  .object({
    studentId: uuidSchema,
    sessionId: uuidSchema,
    type: z.enum(STUDENT_DISCOUNT_TYPES).default('scholarship'),
    name: z.string().trim().min(1).max(160),
    amountKobo: positiveKoboSchema.nullable().optional(),
    percentBasisPoints: z.coerce.number().int().min(1).max(10000).nullable().optional(),
    isActive: z.coerce.boolean().default(true),
    reason: z.string().trim().max(500).optional().or(z.literal('')),
  })
  .refine(
    (v) => Boolean(v.amountKobo) !== Boolean(v.percentBasisPoints),
    {
      message: 'Specify either a kobo amount or a percentage, not both.',
    },
  )
export type StudentDiscountCreate = z.infer<typeof studentDiscountCreateSchema>

export const studentDiscountUpdateSchema = z
  .object({
    name: z.string().trim().min(1).max(160).optional(),
    amountKobo: positiveKoboSchema.nullable().optional(),
    percentBasisPoints: z.coerce.number().int().min(1).max(10000).nullable().optional(),
    isActive: z.coerce.boolean().optional(),
    reason: z.string().trim().max(500).optional().or(z.literal('')),
  })
  .refine(
    (v) =>
      v.amountKobo === undefined ||
      v.percentBasisPoints === undefined ||
      Boolean(v.amountKobo) !== Boolean(v.percentBasisPoints),
    {
      message: 'Specify either a kobo amount or a percentage, not both.',
    },
  )
export type StudentDiscountUpdate = z.infer<typeof studentDiscountUpdateSchema>

export const studentDiscountListQuerySchema = paginationQuerySchema.extend({
  studentId: uuidSchema.optional(),
  sessionId: uuidSchema.optional(),
  type: z.enum(STUDENT_DISCOUNT_TYPES).optional(),
  isActive: z.enum(['true', 'false']).optional(),
})
export type StudentDiscountListQuery = z.infer<typeof studentDiscountListQuerySchema>

// ---------------------------------------------------------------------------
// Instalment plans (requirements §5.4 / §19)
// ---------------------------------------------------------------------------
export const instalmentPlanCreateSchema = z.object({
  count: z.coerce.number().int().min(1).max(24),
  firstDueDate: dateStringSchema,
  intervalDays: z.coerce.number().int().min(1).max(365),
})
export type InstalmentPlanCreate = z.infer<typeof instalmentPlanCreateSchema>
