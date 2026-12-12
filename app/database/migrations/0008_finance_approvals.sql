-- Finance approvals (requirements §5.4 / §6.5 / §19.5).
--
-- 1. Fee structures gain an owner-approval state. Existing rows are
--    grandfathered as 'approved' so the live catalogue keeps working;
--    new non-approver edits move a structure to 'pending'.
-- 2. finance_approval_requests implements the maker-checker rule for
--    large refunds and invoice adjustments: one person requests, a
--    different person approves before anything is written.
ALTER TABLE `fee_structures` ADD COLUMN `approval_status` text DEFAULT 'approved' NOT NULL;
--> statement-breakpoint
ALTER TABLE `fee_structures` ADD COLUMN `approved_by_id` text REFERENCES `users`(`id`) ON UPDATE no action ON DELETE set null;
--> statement-breakpoint
ALTER TABLE `fee_structures` ADD COLUMN `approved_at` text;
--> statement-breakpoint
ALTER TABLE `fee_structures` ADD COLUMN `rejection_reason` text;
--> statement-breakpoint
ALTER TABLE `fee_structures` ADD COLUMN `submitted_at` text;
--> statement-breakpoint
CREATE INDEX `fee_structures_approval_idx` ON `fee_structures` (`approval_status`);
--> statement-breakpoint
CREATE TABLE `finance_approval_requests` (
	`id` text PRIMARY KEY NOT NULL,
	`type` text NOT NULL,
	`status` text DEFAULT 'pending' NOT NULL,
	`payment_id` text,
	`invoice_id` text,
	`amount` integer NOT NULL,
	`reason` text NOT NULL,
	`requested_by_id` text,
	`requested_at` text NOT NULL,
	`decided_by_id` text,
	`decided_at` text,
	`decision_notes` text,
	`applied_at` text,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL,
	FOREIGN KEY (`payment_id`) REFERENCES `payments`(`id`) ON UPDATE no action ON DELETE restrict,
	FOREIGN KEY (`invoice_id`) REFERENCES `student_invoices`(`id`) ON UPDATE no action ON DELETE restrict,
	FOREIGN KEY (`requested_by_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE set null,
	FOREIGN KEY (`decided_by_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE set null,
	CONSTRAINT `finance_approval_type_check` CHECK (`type` IN ('payment_refund','invoice_adjustment')),
	CONSTRAINT `finance_approval_status_check` CHECK (`status` IN ('pending','approved','rejected','cancelled'))
);
--> statement-breakpoint
CREATE INDEX `finance_approvals_status_idx` ON `finance_approval_requests` (`status`);
--> statement-breakpoint
CREATE INDEX `finance_approvals_type_idx` ON `finance_approval_requests` (`type`);
--> statement-breakpoint
CREATE INDEX `finance_approvals_payment_idx` ON `finance_approval_requests` (`payment_id`);
--> statement-breakpoint
CREATE INDEX `finance_approvals_invoice_idx` ON `finance_approval_requests` (`invoice_id`);
