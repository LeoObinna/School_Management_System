/**
 * Finance operations tables (Phase 5, requirements §19).
 *
 * Adds the accounting layer that sits beside the existing fee/invoice/
 * payment sub-ledger in `finance.ts`:
 *
 *   ledger_accounts -> ledger_transactions -> ledger_entries
 *   payment_refunds            (maker-checker via shared approvals)
 *   bank_accounts -> bank_statements -> bank_statement_lines
 *                  -> bank_reconciliations (manual matching only)
 *   vendors -> expenses, expense_categories -> expenses
 *   budgets -> budget_lines
 *   salary_components, staff_salaries
 *   payroll_runs -> payroll_items -> payslips
 *
 * Conventions are identical to the rest of the schema: TEXT UUID ids,
 * INTEGER kobo for every amount, ISO-8601 UTC timestamps, `YYYY-MM-DD`
 * dates and TEXT+CHECK enums. Nothing is hard-deleted: states move and
 * historical rows stay.
 */
import {
  sqliteTable,
  text,
  integer,
  uniqueIndex,
  index,
} from 'drizzle-orm/sqlite-core'
import { users } from './core'
import { approvalRequests } from './approvals'
import { academicSessions } from './academics'
import { staffProfiles } from './people'
import { studentInvoices, payments } from './finance'
import {
  ledgerAccountTypeEnum,
  ledgerSourceTypeEnum,
  refundStatusEnum,
  bankStatementStatusEnum,
  bankLineStatusEnum,
  expenseStatusEnum,
  budgetStatusEnum,
  salaryComponentTypeEnum,
  payrollRunStatusEnum,
  payslipStatusEnum,
  paymentMethodEnum,
} from './enums'

// ---------------------------------------------------------------------------
// Chart of accounts
//
// Account ids are deterministic (`ledger-account-<code>`) so posting code
// can reference them as constants and the migration can seed them with
// plain INSERTs — no lookup query is needed inside a write batch.
// ---------------------------------------------------------------------------
export const ledgerAccounts = sqliteTable(
  'ledger_accounts',
  {
    id: text('id').primaryKey(),
    code: text('code').notNull(),
    name: text('name').notNull(),
    type: ledgerAccountTypeEnum('type').notNull(),
    description: text('description'),
    isActive: integer('is_active', { mode: 'boolean' })
      .default(true)
      .notNull(),
    createdAt: text('created_at')
      .$defaultFn(() => new Date().toISOString())
      .notNull(),
    updatedAt: text('updated_at')
      .$defaultFn(() => new Date().toISOString())
      .notNull(),
  },
  (t) => ({
    codeIdx: uniqueIndex('ledger_accounts_code_idx').on(t.code),
    typeIdx: index('ledger_accounts_type_idx').on(t.type),
  }),
)

// ---------------------------------------------------------------------------
// Journals — one balanced transaction per source record, idempotent by key
// ---------------------------------------------------------------------------
export const ledgerTransactions = sqliteTable(
  'ledger_transactions',
  {
    id: text('id')
      .primaryKey()
      .$defaultFn(() => crypto.randomUUID()),
    // e.g. `payment:7f2c…:verified` — a unique second write is rejected.
    idempotencyKey: text('idempotency_key').notNull(),
    sourceType: ledgerSourceTypeEnum('source_type').notNull(),
    sourceId: text('source_id'),
    memo: text('memo'),
    postedAt: text('posted_at').notNull(),
    postedById: text('posted_by_id').references(() => users.id, {
      onDelete: 'set null',
    }),
    createdAt: text('created_at')
      .$defaultFn(() => new Date().toISOString())
      .notNull(),
  },
  (t) => ({
    idempotencyIdx: uniqueIndex('ledger_transactions_key_idx').on(
      t.idempotencyKey,
    ),
    sourceIdx: index('ledger_transactions_source_idx').on(
      t.sourceType,
      t.sourceId,
    ),
    postedIdx: index('ledger_transactions_posted_idx').on(t.postedAt),
  }),
)

export const ledgerEntries = sqliteTable(
  'ledger_entries',
  {
    id: text('id')
      .primaryKey()
      .$defaultFn(() => crypto.randomUUID()),
    transactionId: text('transaction_id')
      .notNull()
      .references(() => ledgerTransactions.id, { onDelete: 'cascade' }),
    accountId: text('account_id')
      .notNull()
      .references(() => ledgerAccounts.id, { onDelete: 'restrict' }),
    // Exactly one of debit/credit is non-zero per line (service-enforced).
    debitKobo: integer('debit_kobo').default(0).notNull(),
    creditKobo: integer('credit_kobo').default(0).notNull(),
    memo: text('memo'),
    createdAt: text('created_at')
      .$defaultFn(() => new Date().toISOString())
      .notNull(),
  },
  (t) => ({
    transactionIdx: index('ledger_entries_transaction_idx').on(
      t.transactionId,
    ),
    accountIdx: index('ledger_entries_account_idx').on(t.accountId),
  }),
)

// ---------------------------------------------------------------------------
// Parent/student refunds (maker-checker through the shared approval service)
// ---------------------------------------------------------------------------
export const paymentRefunds = sqliteTable(
  'payment_refunds',
  {
    id: text('id')
      .primaryKey()
      .$defaultFn(() => crypto.randomUUID()),
    paymentId: text('payment_id')
      .notNull()
      .references(() => payments.id, { onDelete: 'restrict' }),
    invoiceId: text('invoice_id')
      .notNull()
      .references(() => studentInvoices.id, { onDelete: 'restrict' }),
    amountKobo: integer('amount_kobo').notNull(),
    reason: text('reason').notNull(),
    status: refundStatusEnum('status').default('pending').notNull(),
    /** Shared approval_requests row that decides this refund. */
    approvalRequestId: text('approval_request_id').references(
      () => approvalRequests.id,
      { onDelete: 'set null' },
    ),
    requestedById: text('requested_by_id').references(() => users.id, {
      onDelete: 'set null',
    }),
    requestedAt: text('requested_at')
      .$defaultFn(() => new Date().toISOString())
      .notNull(),
    decidedById: text('decided_by_id').references(() => users.id, {
      onDelete: 'set null',
    }),
    decidedAt: text('decided_at'),
    processedAt: text('processed_at'),
    decisionNotes: text('decision_notes'),
    createdAt: text('created_at')
      .$defaultFn(() => new Date().toISOString())
      .notNull(),
    updatedAt: text('updated_at')
      .$defaultFn(() => new Date().toISOString())
      .notNull(),
  },
  (t) => ({
    paymentIdx: index('payment_refunds_payment_idx').on(t.paymentId),
    statusIdx: index('payment_refunds_status_idx').on(t.status),
  }),
)

// ---------------------------------------------------------------------------
// Banking — accounts, statements, lines and manual matches
// ---------------------------------------------------------------------------
export const bankAccounts = sqliteTable(
  'bank_accounts',
  {
    id: text('id')
      .primaryKey()
      .$defaultFn(() => crypto.randomUUID()),
    name: text('name').notNull(),
    bankName: text('bank_name').notNull(),
    accountNumber: text('account_number').notNull(),
    /** GL account this bank account posts to (default 1010 Bank). */
    ledgerAccountId: text('ledger_account_id').references(
      () => ledgerAccounts.id,
      { onDelete: 'set null' },
    ),
    isActive: integer('is_active', { mode: 'boolean' })
      .default(true)
      .notNull(),
    createdAt: text('created_at')
      .$defaultFn(() => new Date().toISOString())
      .notNull(),
    updatedAt: text('updated_at')
      .$defaultFn(() => new Date().toISOString())
      .notNull(),
  },
  (t) => ({
    accountIdx: uniqueIndex('bank_accounts_number_idx').on(
      t.bankName,
      t.accountNumber,
    ),
  }),
)

export const bankStatements = sqliteTable(
  'bank_statements',
  {
    id: text('id')
      .primaryKey()
      .$defaultFn(() => crypto.randomUUID()),
    bankAccountId: text('bank_account_id')
      .notNull()
      .references(() => bankAccounts.id, { onDelete: 'cascade' }),
    periodStart: text('period_start').notNull(),
    periodEnd: text('period_end').notNull(),
    openingBalanceKobo: integer('opening_balance_kobo').default(0).notNull(),
    closingBalanceKobo: integer('closing_balance_kobo').default(0).notNull(),
    /** `closed` locks the period: lines can no longer be added or matched. */
    status: bankStatementStatusEnum('status').default('open').notNull(),
    closedAt: text('closed_at'),
    closedById: text('closed_by_id').references(() => users.id, {
      onDelete: 'set null',
    }),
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
    periodIdx: uniqueIndex('bank_statements_period_idx').on(
      t.bankAccountId,
      t.periodEnd,
    ),
    statusIdx: index('bank_statements_status_idx').on(t.status),
  }),
)

export const bankStatementLines = sqliteTable(
  'bank_statement_lines',
  {
    id: text('id')
      .primaryKey()
      .$defaultFn(() => crypto.randomUUID()),
    statementId: text('statement_id')
      .notNull()
      .references(() => bankStatements.id, { onDelete: 'cascade' }),
    lineDate: text('line_date').notNull(),
    description: text('description').notNull(),
    /** Signed kobo: positive = money in, negative = money out. */
    amountKobo: integer('amount_kobo').notNull(),
    reference: text('reference'),
    status: bankLineStatusEnum('status').default('unmatched').notNull(),
    matchedPaymentId: text('matched_payment_id').references(
      () => payments.id,
      { onDelete: 'set null' },
    ),
    matchedExpenseId: text('matched_expense_id').references(
      () => expenses.id,
      { onDelete: 'set null' },
    ),
    matchedAt: text('matched_at'),
    matchedById: text('matched_by_id').references(() => users.id, {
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
    statementIdx: index('bank_statement_lines_statement_idx').on(
      t.statementId,
      t.lineDate,
    ),
    statusIdx: index('bank_statement_lines_status_idx').on(t.status),
  }),
)

export const bankReconciliations = sqliteTable(
  'bank_reconciliations',
  {
    id: text('id')
      .primaryKey()
      .$defaultFn(() => crypto.randomUUID()),
    statementId: text('statement_id')
      .notNull()
      .references(() => bankStatements.id, { onDelete: 'cascade' }),
    statementLineId: text('statement_line_id')
      .notNull()
      .references(() => bankStatementLines.id, { onDelete: 'cascade' }),
    paymentId: text('payment_id').references(() => payments.id, {
      onDelete: 'set null',
    }),
    expenseId: text('expense_id'),
    /** Matched amount in kobo (absolute value of the statement line). */
    amountKobo: integer('amount_kobo').notNull(),
    matchedById: text('matched_by_id').references(() => users.id, {
      onDelete: 'set null',
    }),
    matchedAt: text('matched_at').notNull(),
    unmatchedAt: text('unmatched_at'),
    unmatchedById: text('unmatched_by_id').references(() => users.id, {
      onDelete: 'set null',
    }),
    createdAt: text('created_at')
      .$defaultFn(() => new Date().toISOString())
      .notNull(),
  },
  (t) => ({
    statementIdx: index('bank_reconciliations_statement_idx').on(
      t.statementId,
    ),
    lineIdx: index('bank_reconciliations_line_idx').on(t.statementLineId),
  }),
)

// ---------------------------------------------------------------------------
// Vendors, expense categories and expenses
// ---------------------------------------------------------------------------
export const vendors = sqliteTable(
  'vendors',
  {
    id: text('id')
      .primaryKey()
      .$defaultFn(() => crypto.randomUUID()),
    name: text('name').notNull(),
    contactName: text('contact_name'),
    email: text('email'),
    phone: text('phone'),
    address: text('address'),
    notes: text('notes'),
    isActive: integer('is_active', { mode: 'boolean' })
      .default(true)
      .notNull(),
    createdAt: text('created_at')
      .$defaultFn(() => new Date().toISOString())
      .notNull(),
    updatedAt: text('updated_at')
      .$defaultFn(() => new Date().toISOString())
      .notNull(),
  },
  (t) => ({
    nameIdx: uniqueIndex('vendors_name_idx').on(t.name),
  }),
)

export const expenseCategories = sqliteTable(
  'expense_categories',
  {
    id: text('id')
      .primaryKey()
      .$defaultFn(() => crypto.randomUUID()),
    name: text('name').notNull(),
    description: text('description'),
    isActive: integer('is_active', { mode: 'boolean' })
      .default(true)
      .notNull(),
    createdAt: text('created_at')
      .$defaultFn(() => new Date().toISOString())
      .notNull(),
    updatedAt: text('updated_at')
      .$defaultFn(() => new Date().toISOString())
      .notNull(),
  },
  (t) => ({
    nameIdx: uniqueIndex('expense_categories_name_idx').on(t.name),
  }),
)

export const expenses = sqliteTable(
  'expenses',
  {
    id: text('id')
      .primaryKey()
      .$defaultFn(() => crypto.randomUUID()),
    expenseNumber: text('expense_number').notNull(),
    vendorId: text('vendor_id').references(() => vendors.id, {
      onDelete: 'set null',
    }),
    categoryId: text('category_id').references(() => expenseCategories.id, {
      onDelete: 'set null',
    }),
    expenseDate: text('expense_date').notNull(),
    description: text('description').notNull(),
    amountKobo: integer('amount_kobo').notNull(),
    status: expenseStatusEnum('status').default('draft').notNull(),
    approvalRequestId: text('approval_request_id').references(
      () => approvalRequests.id,
      { onDelete: 'set null' },
    ),
    submittedById: text('submitted_by_id').references(() => users.id, {
      onDelete: 'set null',
    }),
    submittedAt: text('submitted_at'),
    approvedById: text('approved_by_id').references(() => users.id, {
      onDelete: 'set null',
    }),
    approvedAt: text('approved_at'),
    rejectionReason: text('rejection_reason'),
    paidAt: text('paid_at'),
    paidById: text('paid_by_id').references(() => users.id, {
      onDelete: 'set null',
    }),
    paymentMethod: paymentMethodEnum('payment_method'),
    paymentReference: text('payment_reference'),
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
    numberIdx: uniqueIndex('expenses_number_idx').on(t.expenseNumber),
    statusIdx: index('expenses_status_idx').on(t.status, t.expenseDate),
    vendorIdx: index('expenses_vendor_idx').on(t.vendorId),
    categoryIdx: index('expenses_category_idx').on(t.categoryId),
  }),
)

// ---------------------------------------------------------------------------
// Budgets (one plan per session + name, approved by the owner)
// ---------------------------------------------------------------------------
export const budgets = sqliteTable(
  'budgets',
  {
    id: text('id')
      .primaryKey()
      .$defaultFn(() => crypto.randomUUID()),
    sessionId: text('session_id')
      .notNull()
      .references(() => academicSessions.id, { onDelete: 'restrict' }),
    name: text('name').notNull(),
    status: budgetStatusEnum('status').default('draft').notNull(),
    totalKobo: integer('total_kobo').default(0).notNull(),
    approvalRequestId: text('approval_request_id').references(
      () => approvalRequests.id,
      { onDelete: 'set null' },
    ),
    submittedById: text('submitted_by_id').references(() => users.id, {
      onDelete: 'set null',
    }),
    submittedAt: text('submitted_at'),
    approvedById: text('approved_by_id').references(() => users.id, {
      onDelete: 'set null',
    }),
    approvedAt: text('approved_at'),
    rejectionReason: text('rejection_reason'),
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
    sessionNameIdx: index('budgets_session_name_idx').on(
      t.sessionId,
      t.name,
    ),
    statusIdx: index('budgets_status_idx').on(t.status),
  }),
)

export const budgetLines = sqliteTable(
  'budget_lines',
  {
    id: text('id')
      .primaryKey()
      .$defaultFn(() => crypto.randomUUID()),
    budgetId: text('budget_id')
      .notNull()
      .references(() => budgets.id, { onDelete: 'cascade' }),
    categoryId: text('category_id').references(() => expenseCategories.id, {
      onDelete: 'set null',
    }),
    description: text('description').notNull(),
    plannedKobo: integer('planned_kobo').notNull(),
    createdAt: text('created_at')
      .$defaultFn(() => new Date().toISOString())
      .notNull(),
    updatedAt: text('updated_at')
      .$defaultFn(() => new Date().toISOString())
      .notNull(),
  },
  (t) => ({
    budgetIdx: index('budget_lines_budget_idx').on(t.budgetId),
    categoryIdx: index('budget_lines_category_idx').on(t.categoryId),
  }),
)

// ---------------------------------------------------------------------------
// Payroll — monthly runs, payslips, salary components (no statutory tables)
// ---------------------------------------------------------------------------
export const salaryComponents = sqliteTable(
  'salary_components',
  {
    id: text('id')
      .primaryKey()
      .$defaultFn(() => crypto.randomUUID()),
    name: text('name').notNull(),
    type: salaryComponentTypeEnum('type').notNull(),
    amountKobo: integer('amount_kobo').notNull(),
    isActive: integer('is_active', { mode: 'boolean' })
      .default(true)
      .notNull(),
    description: text('description'),
    createdAt: text('created_at')
      .$defaultFn(() => new Date().toISOString())
      .notNull(),
    updatedAt: text('updated_at')
      .$defaultFn(() => new Date().toISOString())
      .notNull(),
  },
  (t) => ({
    nameIdx: uniqueIndex('salary_components_name_idx').on(t.name),
  }),
)

export const staffSalaries = sqliteTable(
  'staff_salaries',
  {
    id: text('id')
      .primaryKey()
      .$defaultFn(() => crypto.randomUUID()),
    staffProfileId: text('staff_profile_id')
      .notNull()
      .references(() => staffProfiles.id, { onDelete: 'cascade' }),
    baseSalaryKobo: integer('base_salary_kobo').notNull(),
    effectiveFrom: text('effective_from').notNull(),
    effectiveTo: text('effective_to'),
    isActive: integer('is_active', { mode: 'boolean' })
      .default(true)
      .notNull(),
    notes: text('notes'),
    createdAt: text('created_at')
      .$defaultFn(() => new Date().toISOString())
      .notNull(),
    updatedAt: text('updated_at')
      .$defaultFn(() => new Date().toISOString())
      .notNull(),
  },
  (t) => ({
    staffIdx: index('staff_salaries_staff_idx').on(
      t.staffProfileId,
      t.effectiveFrom,
    ),
  }),
)

export const payrollRuns = sqliteTable(
  'payroll_runs',
  {
    id: text('id')
      .primaryKey()
      .$defaultFn(() => crypto.randomUUID()),
    /** `YYYY-MM` — one run per month school-wide. */
    periodMonth: text('period_month').notNull(),
    sessionId: text('session_id').references(() => academicSessions.id, {
      onDelete: 'set null',
    }),
    status: payrollRunStatusEnum('status').default('draft').notNull(),
    grossKobo: integer('gross_kobo').default(0).notNull(),
    deductionsKobo: integer('deductions_kobo').default(0).notNull(),
    netKobo: integer('net_kobo').default(0).notNull(),
    approvalRequestId: text('approval_request_id').references(
      () => approvalRequests.id,
      { onDelete: 'set null' },
    ),
    submittedById: text('submitted_by_id').references(() => users.id, {
      onDelete: 'set null',
    }),
    submittedAt: text('submitted_at'),
    approvedById: text('approved_by_id').references(() => users.id, {
      onDelete: 'set null',
    }),
    approvedAt: text('approved_at'),
    paidAt: text('paid_at'),
    paidById: text('paid_by_id').references(() => users.id, {
      onDelete: 'set null',
    }),
    paymentMethod: paymentMethodEnum('payment_method'),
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
    periodIdx: uniqueIndex('payroll_runs_period_idx').on(t.periodMonth),
    statusIdx: index('payroll_runs_status_idx').on(t.status),
  }),
)

export const payrollItems = sqliteTable(
  'payroll_items',
  {
    id: text('id')
      .primaryKey()
      .$defaultFn(() => crypto.randomUUID()),
    runId: text('run_id')
      .notNull()
      .references(() => payrollRuns.id, { onDelete: 'cascade' }),
    staffProfileId: text('staff_profile_id')
      .notNull()
      .references(() => staffProfiles.id, { onDelete: 'restrict' }),
    baseKobo: integer('base_kobo').notNull(),
    allowancesKobo: integer('allowances_kobo').default(0).notNull(),
    deductionsKobo: integer('deductions_kobo').default(0).notNull(),
    netKobo: integer('net_kobo').notNull(),
    notes: text('notes'),
    createdAt: text('created_at')
      .$defaultFn(() => new Date().toISOString())
      .notNull(),
  },
  (t) => ({
    runStaffIdx: uniqueIndex('payroll_items_run_staff_idx').on(
      t.runId,
      t.staffProfileId,
    ),
    staffIdx: index('payroll_items_staff_idx').on(t.staffProfileId),
  }),
)

export const payslips = sqliteTable(
  'payslips',
  {
    id: text('id')
      .primaryKey()
      .$defaultFn(() => crypto.randomUUID()),
    payslipNumber: text('payslip_number').notNull(),
    runId: text('run_id')
      .notNull()
      .references(() => payrollRuns.id, { onDelete: 'cascade' }),
    payrollItemId: text('payroll_item_id')
      .notNull()
      .references(() => payrollItems.id, { onDelete: 'cascade' }),
    staffProfileId: text('staff_profile_id')
      .notNull()
      .references(() => staffProfiles.id, { onDelete: 'restrict' }),
    grossKobo: integer('gross_kobo').notNull(),
    deductionsKobo: integer('deductions_kobo').notNull(),
    netKobo: integer('net_kobo').notNull(),
    status: payslipStatusEnum('status').default('issued').notNull(),
    objectKey: text('object_key'),
    issuedById: text('issued_by_id').references(() => users.id, {
      onDelete: 'set null',
    }),
    issuedAt: text('issued_at'),
    createdAt: text('created_at')
      .$defaultFn(() => new Date().toISOString())
      .notNull(),
  },
  (t) => ({
    numberIdx: uniqueIndex('payslips_number_idx').on(t.payslipNumber),
    itemIdx: uniqueIndex('payslips_item_idx').on(t.payrollItemId),
    staffIdx: index('payslips_staff_idx').on(t.staffProfileId),
  }),
)
