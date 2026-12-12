-- Fee discounts (scholarships), invoice discount audit, and instalment
-- plans (requirements §5.4 / §16.1 / §19).
CREATE TABLE `student_discounts` (
	`id` text PRIMARY KEY NOT NULL,
	`student_id` text NOT NULL,
	`session_id` text NOT NULL,
	`type` text DEFAULT 'scholarship' NOT NULL,
	`name` text NOT NULL,
	`amount_kobo` integer,
	`percent_basis_points` integer,
	`is_active` integer DEFAULT true NOT NULL,
	`reason` text,
	`approved_by_id` text,
	`created_by_id` text,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL,
	FOREIGN KEY (`student_id`) REFERENCES `students`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`session_id`) REFERENCES `academic_sessions`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`approved_by_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE set null,
	FOREIGN KEY (`created_by_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE set null,
	CONSTRAINT `student_discount_type_check` CHECK (`type` IN ('scholarship','sibling','staff','other'))
);
--> statement-breakpoint
CREATE INDEX `student_discounts_student_idx` ON `student_discounts` (`student_id`, `session_id`);
--> statement-breakpoint
CREATE TABLE `invoice_discount_applications` (
	`id` text PRIMARY KEY NOT NULL,
	`invoice_id` text NOT NULL,
	`student_discount_id` text,
	`type` text DEFAULT 'other' NOT NULL,
	`description` text NOT NULL,
	`amount_kobo` integer NOT NULL,
	`created_at` text NOT NULL,
	FOREIGN KEY (`invoice_id`) REFERENCES `student_invoices`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`student_discount_id`) REFERENCES `student_discounts`(`id`) ON UPDATE no action ON DELETE set null,
	CONSTRAINT `invoice_discount_type_check` CHECK (`type` IN ('scholarship','sibling','staff','other'))
);
--> statement-breakpoint
CREATE INDEX `invoice_discounts_invoice_idx` ON `invoice_discount_applications` (`invoice_id`);
--> statement-breakpoint
CREATE TABLE `invoice_instalments` (
	`id` text PRIMARY KEY NOT NULL,
	`invoice_id` text NOT NULL,
	`sequence` integer NOT NULL,
	`amount_kobo` integer NOT NULL,
	`due_date` text NOT NULL,
	`amount_paid` integer DEFAULT 0 NOT NULL,
	`status` text DEFAULT 'pending' NOT NULL,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL,
	FOREIGN KEY (`invoice_id`) REFERENCES `student_invoices`(`id`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT `invoice_instalment_status_check` CHECK (`status` IN ('pending','partial','paid'))
);
--> statement-breakpoint
CREATE UNIQUE INDEX `invoice_instalments_seq_idx` ON `invoice_instalments` (`invoice_id`, `sequence`);
--> statement-breakpoint
-- New school-setting keys controlling sibling discounts, default
-- instalment plan, and the report-card hold-for-unpaid policy. These are
-- read with safe defaults in code, but seeded here so the admin settings
-- form shows current values immediately.
INSERT OR IGNORE INTO `school_settings` (`key`, `value`, `type`, `group`, `updated_at`) VALUES
	('fees.sibling_discount_percent', '0', 'number', 'finance', (strftime('%Y-%m-%dT%H:%M:%SZ'))),
	('fees.default_instalment_count', '3', 'number', 'finance', (strftime('%Y-%m-%dT%H:%M:%SZ'))),
	('fees.instalment_interval_days', '30', 'number', 'finance', (strftime('%Y-%m-%dT%H:%M:%SZ'))),
	('report_cards.hold_for_unpaid', 'false', 'string', 'academics', (strftime('%Y-%m-%dT%H:%M:%SZ')));
