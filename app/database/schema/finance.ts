/**
 * Finance tables (README §19).
 *
 * Fee Structure -> Fee Items -> Invoice -> Invoice Items -> Payment
 * -> Verification -> Receipt.
 *
 * ALL monetary columns use INTEGER kobo (₦150,000.00 → 15,000,000)
 * per the v2.0 spec — never float/real — to ensure exact financial
 * arithmetic. Payment provider references and an idempotency key
 * support verified webhooks; browser-reported payment success is
 * never trusted.
 *
 * Phase 2 of the D1 migration (2026-09-22) converted PG types to
 * SQLite/D1: `numeric` money → `integer` kobo, `uuid` → `text` IDs,
 * `timestamp` → text ISO-8601, `date` → text YYYY-MM-DD,
 * `boolean` → integer 0/1, `integer` quantity stays integer.
 * Phase 3 adapts the service layer to read/write kobo values.
 */
import {
  sqliteTable,
  text,
  integer,
  uniqueIndex,
  index,
} from 'drizzle-orm/sqlite-core'
import { sql } from 'drizzle-orm'
import { students } from './people'
import { users } from './core'
import { approvalRequests } from './approvals'
import { academicSessions, terms, classes } from './academics'
import {
  invoiceStatusEnum,
  paymentStatusEnum,
  paymentMethodEnum,
  feeStructureApprovalEnum,
  financeApprovalTypeEnum,
  financeApprovalStatusEnum,
  studentDiscountTypeEnum,
  instalmentStatusEnum,
} from './enums'

// ---------------------------------------------------------------------------
// Fee structures (templates for a session / class)
// ---------------------------------------------------------------------------
export const feeStructures = sqliteTable(
  'fee_structures',
  {
    id: text('id')
      .primaryKey()
      .$defaultFn(() => crypto.randomUUID()),
    sessionId: text('session_id')
      .notNull()
      .references(() => academicSessions.id, { onDelete: 'cascade' }),
    classId: text('class_id').references(() => classes.id, {
      onDelete: 'set null',
    }),
    // Null: charged every term. Set: charged only in that term (Phase 3).
    termId: text('term_id').references(() => terms.id, {
      onDelete: 'set null',
    }),
    name: text('name').notNull(),
    description: text('description'),
    isActive: integer('is_active', { mode: 'boolean' })
      .default(true)
      .notNull(),
    // Owner approval (requirements §6.5): admin/accountant prepare a
    // structure, the owner signs it off before invoices can use it.
    // Existing rows are grandfathered as approved.
    approvalStatus: feeStructureApprovalEnum('approval_status')
      .default('approved')
      .notNull(),
    approvedById: text('approved_by_id').references(() => users.id, {
      onDelete: 'set null',
    }),
    approvedAt: text('approved_at'),
    rejectionReason: text('rejection_reason'),
    submittedAt: text('submitted_at'),
    createdAt: text('created_at')
      .$defaultFn(() => new Date().toISOString())
      .notNull(),
    updatedAt: text('updated_at')
      .$defaultFn(() => new Date().toISOString())
      .notNull(),
  },
  (t) => ({
    sessionIdx: index('fee_structures_session_idx').on(t.sessionId),
    termIdx: index('fee_structures_term_idx').on(t.sessionId, t.termId),
  }),
)

// ---------------------------------------------------------------------------
// Fee heads (Phase 3b): the school-wide rows of the unified bill
// ---------------------------------------------------------------------------
export const FEE_HEAD_SECTIONS = ['termly', 'annual', 'one_off', 'other'] as const
export const FEE_HEAD_PRICING = ['structure', 'option'] as const

export const feeHeads = sqliteTable(
  'fee_heads',
  {
    id: text('id')
      .primaryKey()
      .$defaultFn(() => crypto.randomUUID()),
    name: text('name').notNull(),
    // termly: every term · annual: first bill of the session · one_off:
    // once ever, new pupils only · other: services a pupil signs up for.
    section: text('section', { enum: FEE_HEAD_SECTIONS }).notNull(),
    sortOrder: integer('sort_order').default(0).notNull(),
    // Sibling discounts and scholarships are worked out on these heads only.
    discountable: integer('discountable', { mode: 'boolean' }).default(false).notNull(),
    // structure: priced per class in fee structures · option: priced by
    // the pupil's chosen option (size, route, hours).
    pricing: text('pricing', { enum: FEE_HEAD_PRICING }).default('structure').notNull(),
    defaultQuantity: integer('default_quantity').default(1).notNull(),
    isActive: integer('is_active', { mode: 'boolean' }).default(true).notNull(),
    createdAt: text('created_at')
      .$defaultFn(() => new Date().toISOString())
      .notNull(),
    updatedAt: text('updated_at')
      .$defaultFn(() => new Date().toISOString())
      .notNull(),
  },
  (t) => ({
    orderIdx: index('fee_heads_order_idx').on(t.section, t.sortOrder),
  }),
)

export const feeHeadOptions = sqliteTable(
  'fee_head_options',
  {
    id: text('id')
      .primaryKey()
      .$defaultFn(() => crypto.randomUUID()),
    feeHeadId: text('fee_head_id')
      .notNull()
      .references(() => feeHeads.id, { onDelete: 'cascade' }),
    label: text('label').notNull(),
    amount: integer('amount').notNull(),
    sortOrder: integer('sort_order').default(0).notNull(),
    isActive: integer('is_active', { mode: 'boolean' }).default(true).notNull(),
    createdAt: text('created_at')
      .$defaultFn(() => new Date().toISOString())
      .notNull(),
    updatedAt: text('updated_at')
      .$defaultFn(() => new Date().toISOString())
      .notNull(),
  },
  (t) => ({
    headIdx: index('fee_head_options_head_idx').on(t.feeHeadId, t.sortOrder),
  }),
)

export const studentFeeSelections = sqliteTable(
  'student_fee_selections',
  {
    id: text('id')
      .primaryKey()
      .$defaultFn(() => crypto.randomUUID()),
    studentId: text('student_id')
      .notNull()
      .references(() => students.id, { onDelete: 'cascade' }),
    feeHeadId: text('fee_head_id')
      .notNull()
      .references(() => feeHeads.id, { onDelete: 'cascade' }),
    optionId: text('option_id')
      .notNull()
      .references(() => feeHeadOptions.id, { onDelete: 'restrict' }),
    quantity: integer('quantity').default(1).notNull(),
    notes: text('notes'),
    createdById: text('created_by_id').references(() => users.id, { onDelete: 'set null' }),
    createdAt: text('created_at')
      .$defaultFn(() => new Date().toISOString())
      .notNull(),
    updatedAt: text('updated_at')
      .$defaultFn(() => new Date().toISOString())
      .notNull(),
  },
  (t) => ({
    studentHeadIdx: uniqueIndex('student_fee_selections_idx').on(t.studentId, t.feeHeadId),
  }),
)

// ---------------------------------------------------------------------------
// Fee items (line definitions within a structure)
// ---------------------------------------------------------------------------
export const feeItems = sqliteTable('fee_items', {
  id: text('id')
    .primaryKey()
    .$defaultFn(() => crypto.randomUUID()),
  feeStructureId: text('fee_structure_id')
    .notNull()
    .references(() => feeStructures.id, { onDelete: 'cascade' }),
  name: text('name').notNull(),
  description: text('description'),
  // Amount in kobo (₦150,000.00 → 15,000,000).
  amount: integer('amount').notNull(),
  isOptional: integer('is_optional', { mode: 'boolean' })
    .default(false)
    .notNull(),
  dueDate: text('due_date'),
  feeHeadId: text('fee_head_id').references(() => feeHeads.id, { onDelete: 'set null' }),
  createdAt: text('created_at')
    .$defaultFn(() => new Date().toISOString())
    .notNull(),
})

// ---------------------------------------------------------------------------
// Student invoices
// ---------------------------------------------------------------------------
export const studentInvoices = sqliteTable(
  'student_invoices',
  {
    id: text('id')
      .primaryKey()
      .$defaultFn(() => crypto.randomUUID()),
    invoiceNumber: text('invoice_number').notNull(),
    studentId: text('student_id')
      .notNull()
      .references(() => students.id, { onDelete: 'restrict' }),
    sessionId: text('session_id')
      .notNull()
      .references(() => academicSessions.id, { onDelete: 'restrict' }),
    termId: text('term_id').references(() => terms.id, {
      onDelete: 'set null',
    }),
    issueDate: text('issue_date').notNull(),
    dueDate: text('due_date'),
    // All monetary fields in kobo (₦0.00 → 0).
    subtotal: integer('subtotal').default(0).notNull(),
    discount: integer('discount').default(0).notNull(),
    tax: integer('tax').default(0).notNull(),
    total: integer('total').default(0).notNull(),
    amountPaid: integer('amount_paid').default(0).notNull(),
    balance: integer('balance').default(0).notNull(),
    status: invoiceStatusEnum('status').default('draft').notNull(),
    // What the bill is for (Phase 3). One live term_fees invoice per
    // pupil per term is enforced by a partial unique index.
    kind: text('kind', {
      enum: ['manual', 'term_fees', 'charge', 'opening_balance'],
    })
      .default('manual')
      .notNull(),
    notes: text('notes'),
    createdById: text('created_by_id').references(() => users.id, {
      onDelete: 'set null',
    }),
    createdAt: text('created_at')
      .$defaultFn(() => new Date().toISOString())
      .notNull(),
    updatedAt: text('updated_at')
      .$defaultFn(() => new Date().toISOString())
      .notNull(),
  },
  (t) => ({
    invoiceNoIdx: uniqueIndex('student_invoices_no_idx').on(t.invoiceNumber),
    studentIdx: index('student_invoices_student_idx').on(
      t.studentId,
      t.sessionId,
      t.termId,
    ),
    termFeesIdx: uniqueIndex('student_invoices_term_fees_idx')
      .on(t.studentId, t.sessionId, t.termId)
      .where(sql`${t.kind} = 'term_fees' AND ${t.status} <> 'void'`),
    openIdx: index('student_invoices_open_idx').on(
      t.studentId,
      t.status,
      t.issueDate,
    ),
  }),
)

// ---------------------------------------------------------------------------
// Invoice items
// ---------------------------------------------------------------------------
export const invoiceItems = sqliteTable('invoice_items', {
  id: text('id')
    .primaryKey()
    .$defaultFn(() => crypto.randomUUID()),
  invoiceId: text('invoice_id')
    .notNull()
    .references(() => studentInvoices.id, { onDelete: 'cascade' }),
  feeItemId: text('fee_item_id').references(() => feeItems.id, {
    onDelete: 'set null',
  }),
  // Stable across fee-structure edits (which replace fee items).
  feeHeadId: text('fee_head_id').references(() => feeHeads.id, { onDelete: 'set null' }),
  description: text('description').notNull(),
  quantity: integer('quantity').default(1).notNull(),
  // All monetary fields in kobo.
  unitAmount: integer('unit_amount').notNull(),
  lineTotal: integer('line_total').notNull(),
  createdAt: text('created_at')
    .$defaultFn(() => new Date().toISOString())
    .notNull(),
})

// ---------------------------------------------------------------------------
// Payments
// ---------------------------------------------------------------------------
export const payments = sqliteTable(
  'payments',
  {
    id: text('id')
      .primaryKey()
      .$defaultFn(() => crypto.randomUUID()),
    paymentReference: text('payment_reference').notNull(),
    invoiceId: text('invoice_id')
      .notNull()
      .references(() => studentInvoices.id, { onDelete: 'restrict' }),
    studentId: text('student_id')
      .notNull()
      .references(() => students.id, { onDelete: 'restrict' }),
    // Amount in kobo.
    amount: integer('amount').notNull(),
    method: paymentMethodEnum('method').default('cash').notNull(),
    status: paymentStatusEnum('status').default('pending').notNull(),
    providerReference: text('provider_reference'),
    // Idempotency key from the payment gateway webhook.
    idempotencyKey: text('idempotency_key'),
    webhookPayload: text('webhook_payload'), // stored for audit/verification
    paidAt: text('paid_at'),
    verifiedAt: text('verified_at'),
    verifiedById: text('verified_by_id').references(() => users.id, {
      onDelete: 'set null',
    }),
    // Who entered it; large cash needs someone else to confirm (0035).
    recordedById: text('recorded_by_id').references(() => users.id, {
      onDelete: 'set null',
    }),
    needsSecondPerson: integer('needs_second_person', { mode: 'boolean' })
      .default(false)
      .notNull(),
    refundedAt: text('refunded_at'),
    notes: text('notes'),
    createdAt: text('created_at')
      .$defaultFn(() => new Date().toISOString())
      .notNull(),
    updatedAt: text('updated_at')
      .$defaultFn(() => new Date().toISOString())
      .notNull(),
  },
  (t) => ({
    paymentRefIdx: uniqueIndex('payments_reference_idx').on(
      t.paymentReference,
    ),
    idempotencyIdx: uniqueIndex('payments_idempotency_idx').on(
      t.idempotencyKey,
    ),
    invoiceIdx: index('payments_invoice_idx').on(t.invoiceId),
    studentIdx: index('payments_student_idx').on(t.studentId),
  }),
)

// ---------------------------------------------------------------------------
// Payment receipts
// ---------------------------------------------------------------------------
export const paymentReceipts = sqliteTable(
  'payment_receipts',
  {
    id: text('id')
      .primaryKey()
      .$defaultFn(() => crypto.randomUUID()),
    receiptNumber: text('receipt_number').notNull(),
    paymentId: text('payment_id')
      .notNull()
      .references(() => payments.id, { onDelete: 'restrict' }),
    objectKey: text('object_key'), // PDF stored in R2
    issuedById: text('issued_by_id').references(() => users.id, {
      onDelete: 'set null',
    }),
    issuedAt: text('issued_at')
      .$defaultFn(() => new Date().toISOString())
      .notNull(),
    createdAt: text('created_at')
      .$defaultFn(() => new Date().toISOString())
      .notNull(),
  },
  (t) => ({
    receiptNoIdx: uniqueIndex('payment_receipts_no_idx').on(t.receiptNumber),
    paymentIdx: index('payment_receipts_payment_idx').on(t.paymentId),
  }),
)

// ---------------------------------------------------------------------------
// Maker-checker approval requests (requirements §5.4 / §19.5)
//
// A finance officer (maker) submits a large refund or invoice
// adjustment; a second person holding `payments.approve` (checker)
// approves or rejects it. Nothing is applied until approval, and the
// full trail (who asked, who decided, when) is retained.
// ---------------------------------------------------------------------------
export const financeApprovalRequests = sqliteTable(
  'finance_approval_requests',
  {
    id: text('id')
      .primaryKey()
      .$defaultFn(() => crypto.randomUUID()),
    type: financeApprovalTypeEnum('type').notNull(),
    status: financeApprovalStatusEnum('status').default('pending').notNull(),
    // Exactly one of these is set, depending on `type`.
    paymentId: text('payment_id').references(() => payments.id, {
      onDelete: 'restrict',
    }),
    invoiceId: text('invoice_id').references(() => studentInvoices.id, {
      onDelete: 'restrict',
    }),
    // Amount in kobo (refund value or adjustment write-off).
    amount: integer('amount').notNull(),
    reason: text('reason').notNull(),
    requestedById: text('requested_by_id').references(() => users.id, {
      onDelete: 'set null',
    }),
    requestedAt: text('requested_at').notNull(),
    decidedById: text('decided_by_id').references(() => users.id, {
      onDelete: 'set null',
    }),
    decidedAt: text('decided_at'),
    decisionNotes: text('decision_notes'),
    // Set when the approved action has actually been written.
    appliedAt: text('applied_at'),
    createdAt: text('created_at')
      .$defaultFn(() => new Date().toISOString())
      .notNull(),
    updatedAt: text('updated_at')
      .$defaultFn(() => new Date().toISOString())
      .notNull(),
  },
  (t) => ({
    statusIdx: index('finance_approvals_status_idx').on(t.status),
    typeIdx: index('finance_approvals_type_idx').on(t.type),
    paymentIdx: index('finance_approvals_payment_idx').on(t.paymentId),
    invoiceIdx: index('finance_approvals_invoice_idx').on(t.invoiceId),
  }),
)

// ---------------------------------------------------------------------------
// Student discounts / scholarships (requirements §5.4 / §16.1)
//
// A row grants a student a fee reduction for a session. Either a fixed
// kobo amount or a percentage (stored in basis points, 0–10000 so
// 12.5% = 1250) of the invoice subtotal. The automatic sibling discount
// is NOT stored here — it is derived from school settings + sibling
// enrolment at invoice time and recorded in invoice_discount_applications.
// ---------------------------------------------------------------------------
export const studentDiscounts = sqliteTable(
  'student_discounts',
  {
    id: text('id')
      .primaryKey()
      .$defaultFn(() => crypto.randomUUID()),
    studentId: text('student_id')
      .notNull()
      .references(() => students.id, { onDelete: 'cascade' }),
    sessionId: text('session_id')
      .notNull()
      .references(() => academicSessions.id, { onDelete: 'cascade' }),
    type: studentDiscountTypeEnum('type').default('scholarship').notNull(),
    name: text('name').notNull(),
    // Fixed amount in kobo. Mutually exclusive with percentBasisPoints
    // (enforced in the service).
    amountKobo: integer('amount_kobo'),
    // Percentage in basis points (10000 = 100%). Null when amountKobo set.
    percentBasisPoints: integer('percent_basis_points'),
    isActive: integer('is_active', { mode: 'boolean' })
      .default(true)
      .notNull(),
    reason: text('reason'),
    approvedById: text('approved_by_id').references(() => users.id, {
      onDelete: 'set null',
    }),
    // Phase 5: discounts at or above the approval threshold stay
    // inactive until the owner approves the shared approval request.
    approvalRequestId: text('approval_request_id').references(
      () => approvalRequests.id,
      { onDelete: 'set null' },
    ),
    createdById: text('created_by_id').references(() => users.id, {
      onDelete: 'set null',
    }),
    createdAt: text('created_at')
      .$defaultFn(() => new Date().toISOString())
      .notNull(),
    updatedAt: text('updated_at')
      .$defaultFn(() => new Date().toISOString())
      .notNull(),
  },
  (t) => ({
    studentIdx: index('student_discounts_student_idx').on(
      t.studentId,
      t.sessionId,
    ),
  }),
)

// ---------------------------------------------------------------------------
// Invoice discount applications — audit trail of every discount line
// applied to an invoice (manual, scholarship, sibling, etc.).
// ---------------------------------------------------------------------------
export const invoiceDiscountApplications = sqliteTable(
  'invoice_discount_applications',
  {
    id: text('id')
      .primaryKey()
      .$defaultFn(() => crypto.randomUUID()),
    invoiceId: text('invoice_id')
      .notNull()
      .references(() => studentInvoices.id, { onDelete: 'cascade' }),
    studentDiscountId: text('student_discount_id').references(
      () => studentDiscounts.id,
      { onDelete: 'set null' },
    ),
    type: studentDiscountTypeEnum('type').default('other').notNull(),
    description: text('description').notNull(),
    amountKobo: integer('amount_kobo').notNull(),
    createdAt: text('created_at')
      .$defaultFn(() => new Date().toISOString())
      .notNull(),
  },
  (t) => ({
    invoiceIdx: index('invoice_discounts_invoice_idx').on(t.invoiceId),
  }),
)

// ---------------------------------------------------------------------------
// Invoice instalments (requirements §5.4 / §19).
//
// Splits an invoice balance into dated collection lines. Payment
// verification and refunds re-allocate the amount paid oldest-first, so
// each instalment's status stays in sync with reality.
// ---------------------------------------------------------------------------
export const invoiceInstalments = sqliteTable(
  'invoice_instalments',
  {
    id: text('id')
      .primaryKey()
      .$defaultFn(() => crypto.randomUUID()),
    invoiceId: text('invoice_id')
      .notNull()
      .references(() => studentInvoices.id, { onDelete: 'cascade' }),
    sequence: integer('sequence').notNull(),
    amountKobo: integer('amount_kobo').notNull(),
    dueDate: text('due_date').notNull(),
    amountPaid: integer('amount_paid').default(0).notNull(),
    status: instalmentStatusEnum('status').default('pending').notNull(),
    createdAt: text('created_at')
      .$defaultFn(() => new Date().toISOString())
      .notNull(),
    updatedAt: text('updated_at')
      .$defaultFn(() => new Date().toISOString())
      .notNull(),
  },
  (t) => ({
    invoiceSeqIdx: uniqueIndex('invoice_instalments_seq_idx').on(
      t.invoiceId,
      t.sequence,
    ),
  }),
)
