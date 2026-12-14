-- Phase 5 — finance operations: double-entry ledger, refunds, debtors
-- ageing support, vendors/expenses/budgets, manual bank reconciliation
-- and monthly payroll with payslips.
--
-- Decisions applied here:
--   * Bank reconciliation is manual matching only — no CSV import tables.
--   * Payroll is monthly runs + payslips only — no statutory PAYE/NHF/
--     pension tables or rates.
--   * Maker-checker uses the Phase 1 shared `approval_requests` table.

-- ---------------------------------------------------------------------------
-- Large discounts keep a link to their approval request
-- ---------------------------------------------------------------------------
ALTER TABLE `student_discounts` ADD COLUMN `approval_request_id` text REFERENCES `approval_requests`(`id`) ON UPDATE no action ON DELETE set null;
--> statement-breakpoint

-- ---------------------------------------------------------------------------
-- Chart of accounts (deterministic ids: `ledger-account-<code>`)
-- ---------------------------------------------------------------------------
CREATE TABLE `ledger_accounts` (
	`id` text PRIMARY KEY NOT NULL,
	`code` text NOT NULL,
	`name` text NOT NULL,
	`type` text NOT NULL CHECK (`type` IN ('asset', 'liability', 'equity', 'income', 'expense')),
	`description` text,
	`is_active` integer NOT NULL DEFAULT 1,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `ledger_accounts_code_idx` ON `ledger_accounts` (`code`);
--> statement-breakpoint
CREATE INDEX `ledger_accounts_type_idx` ON `ledger_accounts` (`type`);
--> statement-breakpoint
INSERT INTO `ledger_accounts` (`id`, `code`, `name`, `type`, `description`, `is_active`, `created_at`, `updated_at`) VALUES
	('ledger-account-1000', '1000', 'Cash on hand', 'asset', NULL, 1, '2026-01-01T00:00:00.000Z', '2026-01-01T00:00:00.000Z'),
	('ledger-account-1010', '1010', 'Bank', 'asset', NULL, 1, '2026-01-01T00:00:00.000Z', '2026-01-01T00:00:00.000Z'),
	('ledger-account-1100', '1100', 'Accounts receivable', 'asset', NULL, 1, '2026-01-01T00:00:00.000Z', '2026-01-01T00:00:00.000Z'),
	('ledger-account-2000', '2000', 'Accounts payable', 'liability', NULL, 1, '2026-01-01T00:00:00.000Z', '2026-01-01T00:00:00.000Z'),
	('ledger-account-3000', '3000', 'Retained surplus', 'equity', NULL, 1, '2026-01-01T00:00:00.000Z', '2026-01-01T00:00:00.000Z'),
	('ledger-account-4000', '4000', 'Fee income', 'income', NULL, 1, '2026-01-01T00:00:00.000Z', '2026-01-01T00:00:00.000Z'),
	('ledger-account-4010', '4010', 'Other income', 'income', NULL, 1, '2026-01-01T00:00:00.000Z', '2026-01-01T00:00:00.000Z'),
	('ledger-account-5000', '5000', 'Discounts and scholarships', 'expense', NULL, 1, '2026-01-01T00:00:00.000Z', '2026-01-01T00:00:00.000Z'),
	('ledger-account-5100', '5100', 'Operating expenses', 'expense', NULL, 1, '2026-01-01T00:00:00.000Z', '2026-01-01T00:00:00.000Z'),
	('ledger-account-5200', '5200', 'Salaries and wages', 'expense', NULL, 1, '2026-01-01T00:00:00.000Z', '2026-01-01T00:00:00.000Z'),
	('ledger-account-5300', '5300', 'Bank charges', 'expense', NULL, 1, '2026-01-01T00:00:00.000Z', '2026-01-01T00:00:00.000Z');
--> statement-breakpoint

-- ---------------------------------------------------------------------------
-- Journals — one balanced transaction per business event
-- ---------------------------------------------------------------------------
CREATE TABLE `ledger_transactions` (
	`id` text PRIMARY KEY NOT NULL,
	`idempotency_key` text NOT NULL,
	`source_type` text NOT NULL CHECK (`source_type` IN ('invoice', 'payment', 'refund', 'invoice_adjustment', 'expense', 'payroll', 'opening', 'manual')),
	`source_id` text,
	`memo` text,
	`posted_at` text NOT NULL,
	`posted_by_id` text,
	`created_at` text NOT NULL,
	FOREIGN KEY (`posted_by_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE UNIQUE INDEX `ledger_transactions_key_idx` ON `ledger_transactions` (`idempotency_key`);
--> statement-breakpoint
CREATE INDEX `ledger_transactions_source_idx` ON `ledger_transactions` (`source_type`, `source_id`);
--> statement-breakpoint
CREATE INDEX `ledger_transactions_posted_idx` ON `ledger_transactions` (`posted_at`);
--> statement-breakpoint
CREATE TABLE `ledger_entries` (
	`id` text PRIMARY KEY NOT NULL,
	`transaction_id` text NOT NULL,
	`account_id` text NOT NULL,
	`debit_kobo` integer NOT NULL DEFAULT 0,
	`credit_kobo` integer NOT NULL DEFAULT 0,
	`memo` text,
	`created_at` text NOT NULL,
	FOREIGN KEY (`transaction_id`) REFERENCES `ledger_transactions`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`account_id`) REFERENCES `ledger_accounts`(`id`) ON UPDATE no action ON DELETE restrict
);
--> statement-breakpoint
CREATE INDEX `ledger_entries_transaction_idx` ON `ledger_entries` (`transaction_id`);
--> statement-breakpoint
CREATE INDEX `ledger_entries_account_idx` ON `ledger_entries` (`account_id`);
--> statement-breakpoint

-- ---------------------------------------------------------------------------
-- Vendors, expense categories and expenses
-- ---------------------------------------------------------------------------
CREATE TABLE `vendors` (
	`id` text PRIMARY KEY NOT NULL,
	`name` text NOT NULL,
	`contact_name` text,
	`email` text,
	`phone` text,
	`address` text,
	`notes` text,
	`is_active` integer NOT NULL DEFAULT 1,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `vendors_name_idx` ON `vendors` (`name`);
--> statement-breakpoint
CREATE TABLE `expense_categories` (
	`id` text PRIMARY KEY NOT NULL,
	`name` text NOT NULL,
	`description` text,
	`is_active` integer NOT NULL DEFAULT 1,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `expense_categories_name_idx` ON `expense_categories` (`name`);
--> statement-breakpoint
CREATE TABLE `expenses` (
	`id` text PRIMARY KEY NOT NULL,
	`expense_number` text NOT NULL,
	`vendor_id` text,
	`category_id` text,
	`expense_date` text NOT NULL,
	`description` text NOT NULL,
	`amount_kobo` integer NOT NULL,
	`status` text NOT NULL DEFAULT 'draft' CHECK (`status` IN ('draft', 'submitted', 'approved', 'rejected', 'paid', 'void')),
	`approval_request_id` text,
	`submitted_by_id` text,
	`submitted_at` text,
	`approved_by_id` text,
	`approved_at` text,
	`rejection_reason` text,
	`paid_at` text,
	`paid_by_id` text,
	`payment_method` text CHECK (`payment_method` IN ('cash', 'bank_transfer', 'card', 'online_gateway', 'cheque', 'other')),
	`payment_reference` text,
	`notes` text,
	`created_by_id` text,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL,
	FOREIGN KEY (`vendor_id`) REFERENCES `vendors`(`id`) ON UPDATE no action ON DELETE set null,
	FOREIGN KEY (`category_id`) REFERENCES `expense_categories`(`id`) ON UPDATE no action ON DELETE set null,
	FOREIGN KEY (`approval_request_id`) REFERENCES `approval_requests`(`id`) ON UPDATE no action ON DELETE set null,
	FOREIGN KEY (`submitted_by_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE set null,
	FOREIGN KEY (`approved_by_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE set null,
	FOREIGN KEY (`paid_by_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE set null,
	FOREIGN KEY (`created_by_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE UNIQUE INDEX `expenses_number_idx` ON `expenses` (`expense_number`);
--> statement-breakpoint
CREATE INDEX `expenses_status_idx` ON `expenses` (`status`, `expense_date`);
--> statement-breakpoint
CREATE INDEX `expenses_vendor_idx` ON `expenses` (`vendor_id`);
--> statement-breakpoint
CREATE INDEX `expenses_category_idx` ON `expenses` (`category_id`);
--> statement-breakpoint

-- ---------------------------------------------------------------------------
-- Budgets
-- ---------------------------------------------------------------------------
CREATE TABLE `budgets` (
	`id` text PRIMARY KEY NOT NULL,
	`session_id` text NOT NULL,
	`name` text NOT NULL,
	`status` text NOT NULL DEFAULT 'draft' CHECK (`status` IN ('draft', 'submitted', 'approved', 'rejected', 'locked')),
	`total_kobo` integer NOT NULL DEFAULT 0,
	`approval_request_id` text,
	`submitted_by_id` text,
	`submitted_at` text,
	`approved_by_id` text,
	`approved_at` text,
	`rejection_reason` text,
	`notes` text,
	`created_by_id` text,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL,
	FOREIGN KEY (`session_id`) REFERENCES `academic_sessions`(`id`) ON UPDATE no action ON DELETE restrict,
	FOREIGN KEY (`approval_request_id`) REFERENCES `approval_requests`(`id`) ON UPDATE no action ON DELETE set null,
	FOREIGN KEY (`submitted_by_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE set null,
	FOREIGN KEY (`approved_by_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE set null,
	FOREIGN KEY (`created_by_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE INDEX `budgets_session_name_idx` ON `budgets` (`session_id`, `name`);
--> statement-breakpoint
CREATE INDEX `budgets_status_idx` ON `budgets` (`status`);
--> statement-breakpoint
CREATE TABLE `budget_lines` (
	`id` text PRIMARY KEY NOT NULL,
	`budget_id` text NOT NULL,
	`category_id` text,
	`description` text NOT NULL,
	`planned_kobo` integer NOT NULL,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL,
	FOREIGN KEY (`budget_id`) REFERENCES `budgets`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`category_id`) REFERENCES `expense_categories`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE INDEX `budget_lines_budget_idx` ON `budget_lines` (`budget_id`);
--> statement-breakpoint
CREATE INDEX `budget_lines_category_idx` ON `budget_lines` (`category_id`);
--> statement-breakpoint

-- ---------------------------------------------------------------------------
-- Banking — accounts, statements, lines and manual matches
-- ---------------------------------------------------------------------------
CREATE TABLE `bank_accounts` (
	`id` text PRIMARY KEY NOT NULL,
	`name` text NOT NULL,
	`bank_name` text NOT NULL,
	`account_number` text NOT NULL,
	`ledger_account_id` text,
	`is_active` integer NOT NULL DEFAULT 1,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL,
	FOREIGN KEY (`ledger_account_id`) REFERENCES `ledger_accounts`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE UNIQUE INDEX `bank_accounts_number_idx` ON `bank_accounts` (`bank_name`, `account_number`);
--> statement-breakpoint
CREATE TABLE `bank_statements` (
	`id` text PRIMARY KEY NOT NULL,
	`bank_account_id` text NOT NULL,
	`period_start` text NOT NULL,
	`period_end` text NOT NULL,
	`opening_balance_kobo` integer NOT NULL DEFAULT 0,
	`closing_balance_kobo` integer NOT NULL DEFAULT 0,
	`status` text NOT NULL DEFAULT 'open' CHECK (`status` IN ('open', 'closed')),
	`closed_at` text,
	`closed_by_id` text,
	`notes` text,
	`created_by_id` text,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL,
	FOREIGN KEY (`bank_account_id`) REFERENCES `bank_accounts`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`closed_by_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE set null,
	FOREIGN KEY (`created_by_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE UNIQUE INDEX `bank_statements_period_idx` ON `bank_statements` (`bank_account_id`, `period_end`);
--> statement-breakpoint
CREATE INDEX `bank_statements_status_idx` ON `bank_statements` (`status`);
--> statement-breakpoint
CREATE TABLE `bank_statement_lines` (
	`id` text PRIMARY KEY NOT NULL,
	`statement_id` text NOT NULL,
	`line_date` text NOT NULL,
	`description` text NOT NULL,
	`amount_kobo` integer NOT NULL,
	`reference` text,
	`status` text NOT NULL DEFAULT 'unmatched' CHECK (`status` IN ('unmatched', 'matched', 'ignored')),
	`matched_payment_id` text,
	`matched_expense_id` text,
	`matched_at` text,
	`matched_by_id` text,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL,
	FOREIGN KEY (`statement_id`) REFERENCES `bank_statements`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`matched_payment_id`) REFERENCES `payments`(`id`) ON UPDATE no action ON DELETE set null,
	FOREIGN KEY (`matched_expense_id`) REFERENCES `expenses`(`id`) ON UPDATE no action ON DELETE set null,
	FOREIGN KEY (`matched_by_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE INDEX `bank_statement_lines_statement_idx` ON `bank_statement_lines` (`statement_id`, `line_date`);
--> statement-breakpoint
CREATE INDEX `bank_statement_lines_status_idx` ON `bank_statement_lines` (`status`);
--> statement-breakpoint
CREATE TABLE `bank_reconciliations` (
	`id` text PRIMARY KEY NOT NULL,
	`statement_id` text NOT NULL,
	`statement_line_id` text NOT NULL,
	`payment_id` text,
	`expense_id` text,
	`amount_kobo` integer NOT NULL,
	`matched_by_id` text,
	`matched_at` text NOT NULL,
	`unmatched_at` text,
	`unmatched_by_id` text,
	`created_at` text NOT NULL,
	FOREIGN KEY (`statement_id`) REFERENCES `bank_statements`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`statement_line_id`) REFERENCES `bank_statement_lines`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`payment_id`) REFERENCES `payments`(`id`) ON UPDATE no action ON DELETE set null,
	FOREIGN KEY (`expense_id`) REFERENCES `expenses`(`id`) ON UPDATE no action ON DELETE set null,
	FOREIGN KEY (`matched_by_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE set null,
	FOREIGN KEY (`unmatched_by_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE INDEX `bank_reconciliations_statement_idx` ON `bank_reconciliations` (`statement_id`);
--> statement-breakpoint
CREATE INDEX `bank_reconciliations_line_idx` ON `bank_reconciliations` (`statement_line_id`);
--> statement-breakpoint

-- ---------------------------------------------------------------------------
-- Payroll — salary components, staff salaries, monthly runs, payslips
-- ---------------------------------------------------------------------------
CREATE TABLE `salary_components` (
	`id` text PRIMARY KEY NOT NULL,
	`name` text NOT NULL,
	`type` text NOT NULL CHECK (`type` IN ('earning', 'deduction')),
	`amount_kobo` integer NOT NULL,
	`is_active` integer NOT NULL DEFAULT 1,
	`description` text,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `salary_components_name_idx` ON `salary_components` (`name`);
--> statement-breakpoint
CREATE TABLE `staff_salaries` (
	`id` text PRIMARY KEY NOT NULL,
	`staff_profile_id` text NOT NULL,
	`base_salary_kobo` integer NOT NULL,
	`effective_from` text NOT NULL,
	`effective_to` text,
	`is_active` integer NOT NULL DEFAULT 1,
	`notes` text,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL,
	FOREIGN KEY (`staff_profile_id`) REFERENCES `staff_profiles`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `staff_salaries_staff_idx` ON `staff_salaries` (`staff_profile_id`, `effective_from`);
--> statement-breakpoint
CREATE TABLE `payroll_runs` (
	`id` text PRIMARY KEY NOT NULL,
	`period_month` text NOT NULL,
	`session_id` text,
	`status` text NOT NULL DEFAULT 'draft' CHECK (`status` IN ('draft', 'submitted', 'approved', 'paid', 'cancelled')),
	`gross_kobo` integer NOT NULL DEFAULT 0,
	`deductions_kobo` integer NOT NULL DEFAULT 0,
	`net_kobo` integer NOT NULL DEFAULT 0,
	`approval_request_id` text,
	`submitted_by_id` text,
	`submitted_at` text,
	`approved_by_id` text,
	`approved_at` text,
	`paid_at` text,
	`paid_by_id` text,
	`payment_method` text CHECK (`payment_method` IN ('cash', 'bank_transfer', 'card', 'online_gateway', 'cheque', 'other')),
	`notes` text,
	`created_by_id` text,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL,
	FOREIGN KEY (`session_id`) REFERENCES `academic_sessions`(`id`) ON UPDATE no action ON DELETE set null,
	FOREIGN KEY (`approval_request_id`) REFERENCES `approval_requests`(`id`) ON UPDATE no action ON DELETE set null,
	FOREIGN KEY (`submitted_by_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE set null,
	FOREIGN KEY (`approved_by_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE set null,
	FOREIGN KEY (`paid_by_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE set null,
	FOREIGN KEY (`created_by_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE UNIQUE INDEX `payroll_runs_period_idx` ON `payroll_runs` (`period_month`);
--> statement-breakpoint
CREATE INDEX `payroll_runs_status_idx` ON `payroll_runs` (`status`);
--> statement-breakpoint
CREATE TABLE `payroll_items` (
	`id` text PRIMARY KEY NOT NULL,
	`run_id` text NOT NULL,
	`staff_profile_id` text NOT NULL,
	`base_kobo` integer NOT NULL,
	`allowances_kobo` integer NOT NULL DEFAULT 0,
	`deductions_kobo` integer NOT NULL DEFAULT 0,
	`net_kobo` integer NOT NULL,
	`notes` text,
	`created_at` text NOT NULL,
	FOREIGN KEY (`run_id`) REFERENCES `payroll_runs`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`staff_profile_id`) REFERENCES `staff_profiles`(`id`) ON UPDATE no action ON DELETE restrict
);
--> statement-breakpoint
CREATE UNIQUE INDEX `payroll_items_run_staff_idx` ON `payroll_items` (`run_id`, `staff_profile_id`);
--> statement-breakpoint
CREATE INDEX `payroll_items_staff_idx` ON `payroll_items` (`staff_profile_id`);
--> statement-breakpoint
CREATE TABLE `payslips` (
	`id` text PRIMARY KEY NOT NULL,
	`payslip_number` text NOT NULL,
	`run_id` text NOT NULL,
	`payroll_item_id` text NOT NULL,
	`staff_profile_id` text NOT NULL,
	`gross_kobo` integer NOT NULL,
	`deductions_kobo` integer NOT NULL,
	`net_kobo` integer NOT NULL,
	`status` text NOT NULL DEFAULT 'issued' CHECK (`status` IN ('draft', 'issued', 'void')),
	`object_key` text,
	`issued_by_id` text,
	`issued_at` text,
	`created_at` text NOT NULL,
	FOREIGN KEY (`run_id`) REFERENCES `payroll_runs`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`payroll_item_id`) REFERENCES `payroll_items`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`staff_profile_id`) REFERENCES `staff_profiles`(`id`) ON UPDATE no action ON DELETE restrict,
	FOREIGN KEY (`issued_by_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE UNIQUE INDEX `payslips_number_idx` ON `payslips` (`payslip_number`);
--> statement-breakpoint
CREATE UNIQUE INDEX `payslips_item_idx` ON `payslips` (`payroll_item_id`);
--> statement-breakpoint
CREATE INDEX `payslips_staff_idx` ON `payslips` (`staff_profile_id`);
--> statement-breakpoint

-- ---------------------------------------------------------------------------
-- Refunds decided through the shared approval service
-- ---------------------------------------------------------------------------
CREATE TABLE `payment_refunds` (
	`id` text PRIMARY KEY NOT NULL,
	`payment_id` text NOT NULL,
	`invoice_id` text NOT NULL,
	`amount_kobo` integer NOT NULL,
	`reason` text NOT NULL,
	`status` text NOT NULL DEFAULT 'pending' CHECK (`status` IN ('pending', 'approved', 'rejected', 'processed', 'cancelled')),
	`approval_request_id` text,
	`requested_by_id` text,
	`requested_at` text NOT NULL,
	`decided_by_id` text,
	`decided_at` text,
	`processed_at` text,
	`decision_notes` text,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL,
	FOREIGN KEY (`payment_id`) REFERENCES `payments`(`id`) ON UPDATE no action ON DELETE restrict,
	FOREIGN KEY (`invoice_id`) REFERENCES `student_invoices`(`id`) ON UPDATE no action ON DELETE restrict,
	FOREIGN KEY (`approval_request_id`) REFERENCES `approval_requests`(`id`) ON UPDATE no action ON DELETE set null,
	FOREIGN KEY (`requested_by_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE set null,
	FOREIGN KEY (`decided_by_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE INDEX `payment_refunds_payment_idx` ON `payment_refunds` (`payment_id`);
--> statement-breakpoint
CREATE INDEX `payment_refunds_status_idx` ON `payment_refunds` (`status`);
