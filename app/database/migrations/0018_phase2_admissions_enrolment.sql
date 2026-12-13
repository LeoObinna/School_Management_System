-- Phase 2: admissions guardians, offers and acceptance invoices, never-
-- reused student numbers, onboarding checklists, ID cards and lifecycle
-- events.
--
-- Existing data is preserved: every `ALTER TABLE` only adds nullable or
-- defaulted columns, and new tables are additive. `admission_applications`
-- rows created before this migration are attached to the default campus.

ALTER TABLE `admission_applications` ADD COLUMN `campus_id` text REFERENCES `campuses`(`id`) ON UPDATE no action ON DELETE restrict;
--> statement-breakpoint
ALTER TABLE `admission_applications` ADD COLUMN `enquiry_source` text;
--> statement-breakpoint
ALTER TABLE `admission_applications` ADD COLUMN `offer_issued_at` text;
--> statement-breakpoint
ALTER TABLE `admission_applications` ADD COLUMN `offer_responded_at` text;
--> statement-breakpoint
ALTER TABLE `admission_applications` ADD COLUMN `workflow_version` integer DEFAULT 0 NOT NULL;
--> statement-breakpoint
ALTER TABLE `admission_applications` ADD COLUMN `decided_by_id` text REFERENCES `users`(`id`) ON UPDATE no action ON DELETE set null;
--> statement-breakpoint
UPDATE `admission_applications` SET `campus_id` = 'campus-main' WHERE `campus_id` IS NULL;
--> statement-breakpoint
CREATE INDEX `admission_apps_campus_idx` ON `admission_applications` (`campus_id`);
--> statement-breakpoint

ALTER TABLE `admission_documents` ADD COLUMN `document_id` text REFERENCES `documents`(`id`) ON UPDATE no action ON DELETE set null;
--> statement-breakpoint
ALTER TABLE `admission_documents` ADD COLUMN `check_status` text DEFAULT 'pending' NOT NULL;
--> statement-breakpoint
ALTER TABLE `admission_documents` ADD COLUMN `verified_by_id` text REFERENCES `users`(`id`) ON UPDATE no action ON DELETE set null;
--> statement-breakpoint
ALTER TABLE `admission_documents` ADD COLUMN `verified_at` text;
--> statement-breakpoint
ALTER TABLE `admission_documents` ADD COLUMN `verification_notes` text;
--> statement-breakpoint

ALTER TABLE `students` ADD COLUMN `admitted_at` text;
--> statement-breakpoint

ALTER TABLE `student_parents` ADD COLUMN `can_view_academic` integer DEFAULT true NOT NULL;
--> statement-breakpoint
ALTER TABLE `student_parents` ADD COLUMN `can_view_finance` integer DEFAULT true NOT NULL;
--> statement-breakpoint
ALTER TABLE `student_parents` ADD COLUMN `can_view_medical` integer DEFAULT false NOT NULL;
--> statement-breakpoint
ALTER TABLE `student_parents` ADD COLUMN `can_pickup` integer DEFAULT false NOT NULL;
--> statement-breakpoint
ALTER TABLE `student_parents` ADD COLUMN `can_receive_notifications` integer DEFAULT true NOT NULL;
--> statement-breakpoint
ALTER TABLE `student_parents` ADD COLUMN `active_from` text;
--> statement-breakpoint
ALTER TABLE `student_parents` ADD COLUMN `active_to` text;
--> statement-breakpoint

CREATE TABLE `admission_guardians` (
	`id` text PRIMARY KEY NOT NULL,
	`application_id` text NOT NULL,
	`first_name` text NOT NULL,
	`last_name` text NOT NULL,
	`other_names` text,
	`relationship` text DEFAULT 'guardian' NOT NULL,
	`phone` text,
	`email` text,
	`address` text,
	`occupation` text,
	`is_primary` integer DEFAULT false NOT NULL,
	`is_emergency_contact` integer DEFAULT false NOT NULL,
	`can_view_academic` integer DEFAULT true NOT NULL,
	`can_view_finance` integer DEFAULT true NOT NULL,
	`can_view_medical` integer DEFAULT false NOT NULL,
	`can_pickup` integer DEFAULT false NOT NULL,
	`can_receive_notifications` integer DEFAULT true NOT NULL,
	`is_active` integer DEFAULT true NOT NULL,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL,
	FOREIGN KEY (`application_id`) REFERENCES `admission_applications`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `admission_guardians_application_idx` ON `admission_guardians` (`application_id`);
--> statement-breakpoint
CREATE INDEX `admission_guardians_email_idx` ON `admission_guardians` (`email`);
--> statement-breakpoint

CREATE TABLE `admission_offers` (
	`id` text PRIMARY KEY NOT NULL,
	`application_id` text NOT NULL,
	`student_id` text,
	`status` text DEFAULT 'issued' NOT NULL,
	`offer_document_id` text,
	`acceptance_invoice_id` text,
	`acceptance_fee_kobo` integer DEFAULT 0 NOT NULL,
	`offered_at` text NOT NULL,
	`expires_at` text NOT NULL,
	`responded_at` text,
	`notes` text,
	`issued_by_id` text,
	`responded_by_id` text,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL,
	FOREIGN KEY (`application_id`) REFERENCES `admission_applications`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`student_id`) REFERENCES `students`(`id`) ON UPDATE no action ON DELETE set null,
	FOREIGN KEY (`offer_document_id`) REFERENCES `documents`(`id`) ON UPDATE no action ON DELETE set null,
	FOREIGN KEY (`acceptance_invoice_id`) REFERENCES `student_invoices`(`id`) ON UPDATE no action ON DELETE set null,
	FOREIGN KEY (`issued_by_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE set null,
	FOREIGN KEY (`responded_by_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE set null,
	CONSTRAINT `admission_offers_status_check` CHECK (`status` IN ('draft','issued','accepted','declined','expired','withdrawn'))
);
--> statement-breakpoint
CREATE UNIQUE INDEX `admission_offers_application_idx` ON `admission_offers` (`application_id`);
--> statement-breakpoint
CREATE INDEX `admission_offers_status_idx` ON `admission_offers` (`status`);
--> statement-breakpoint
CREATE INDEX `admission_offers_expiry_idx` ON `admission_offers` (`expires_at`);
--> statement-breakpoint

CREATE TABLE `student_id_sequences` (
	`id` text PRIMARY KEY NOT NULL,
	`campus_id` text NOT NULL,
	`year` integer NOT NULL,
	`purpose` text DEFAULT 'student' NOT NULL,
	`next_value` integer DEFAULT 1 NOT NULL,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL,
	FOREIGN KEY (`campus_id`) REFERENCES `campuses`(`id`) ON UPDATE no action ON DELETE restrict
);
--> statement-breakpoint
CREATE UNIQUE INDEX `student_id_sequences_scope_idx` ON `student_id_sequences` (`campus_id`,`year`,`purpose`);
--> statement-breakpoint

CREATE TABLE `student_lifecycle_events` (
	`id` text PRIMARY KEY NOT NULL,
	`student_id` text NOT NULL,
	`enrollment_id` text,
	`from_status` text,
	`to_status` text NOT NULL,
	`reason` text,
	`effective_date` text,
	`requested_by_id` text,
	`approved_by_id` text,
	`notes` text,
	`created_at` text NOT NULL,
	FOREIGN KEY (`student_id`) REFERENCES `students`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`enrollment_id`) REFERENCES `student_enrollments`(`id`) ON UPDATE no action ON DELETE set null,
	FOREIGN KEY (`requested_by_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE set null,
	FOREIGN KEY (`approved_by_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE set null,
	CONSTRAINT `student_lifecycle_events_from_status_check` CHECK (`from_status` IN ('applicant','admitted','enrolled','active','graduated','transferred','withdrawn','archived')),
	CONSTRAINT `student_lifecycle_events_to_status_check` CHECK (`to_status` IN ('applicant','admitted','enrolled','active','graduated','transferred','withdrawn','archived'))
);
--> statement-breakpoint
CREATE INDEX `student_lifecycle_student_idx` ON `student_lifecycle_events` (`student_id`);
--> statement-breakpoint
CREATE INDEX `student_lifecycle_to_status_idx` ON `student_lifecycle_events` (`to_status`);
--> statement-breakpoint

CREATE TABLE `student_onboarding_items` (
	`id` text PRIMARY KEY NOT NULL,
	`student_id` text NOT NULL,
	`application_id` text,
	`item_type` text NOT NULL,
	`label` text NOT NULL,
	`status` text DEFAULT 'pending' NOT NULL,
	`evidence_document_id` text,
	`verified_by_id` text,
	`completed_at` text,
	`notes` text,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL,
	FOREIGN KEY (`student_id`) REFERENCES `students`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`application_id`) REFERENCES `admission_applications`(`id`) ON UPDATE no action ON DELETE set null,
	FOREIGN KEY (`evidence_document_id`) REFERENCES `documents`(`id`) ON UPDATE no action ON DELETE set null,
	FOREIGN KEY (`verified_by_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE set null,
	CONSTRAINT `student_onboarding_items_item_type_check` CHECK (`item_type` IN ('documents','medical_form','fees_plan','uniform_books','pickup_setup','other')),
	CONSTRAINT `student_onboarding_items_status_check` CHECK (`status` IN ('pending','in_progress','completed','waived'))
);
--> statement-breakpoint
CREATE INDEX `student_onboarding_student_idx` ON `student_onboarding_items` (`student_id`);
--> statement-breakpoint
CREATE UNIQUE INDEX `student_onboarding_student_item_idx` ON `student_onboarding_items` (`student_id`,`item_type`);
--> statement-breakpoint

CREATE TABLE `id_cards` (
	`id` text PRIMARY KEY NOT NULL,
	`card_number` text NOT NULL,
	`owner_type` text NOT NULL,
	`student_id` text,
	`parent_id` text,
	`version` integer DEFAULT 1 NOT NULL,
	`document_id` text,
	`status` text DEFAULT 'requested' NOT NULL,
	`issued_at` text,
	`expires_at` text,
	`printed_at` text,
	`requested_by_id` text,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL,
	FOREIGN KEY (`student_id`) REFERENCES `students`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`parent_id`) REFERENCES `parents`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`document_id`) REFERENCES `documents`(`id`) ON UPDATE no action ON DELETE set null,
	FOREIGN KEY (`requested_by_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE set null,
	CONSTRAINT `id_cards_owner_type_check` CHECK (`owner_type` IN ('student','guardian','staff')),
	CONSTRAINT `id_cards_status_check` CHECK (`status` IN ('requested','approved','printed','issued','revoked','expired'))
);
--> statement-breakpoint
CREATE UNIQUE INDEX `id_cards_number_idx` ON `id_cards` (`card_number`);
--> statement-breakpoint
CREATE INDEX `id_cards_student_idx` ON `id_cards` (`student_id`);
--> statement-breakpoint
CREATE INDEX `id_cards_parent_idx` ON `id_cards` (`parent_id`);
--> statement-breakpoint
CREATE INDEX `id_cards_status_idx` ON `id_cards` (`status`);
