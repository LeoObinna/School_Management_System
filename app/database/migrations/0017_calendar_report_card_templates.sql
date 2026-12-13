-- Phase 1 Step 8: school-day calendar and versioned report-card templates.
--
-- `school_calendar_days` replaces hard-coded weekend/holiday assumptions:
-- attendance expected-day counts, payroll working days and late-pickup
-- rules read this table. One row per campus per date (upsert semantics).
--
-- `report_card_templates` stores validated JSON layout config. Editing a
-- live template creates a new version so already-rendered report cards
-- keep pointing at the exact template they were produced from.

CREATE TABLE `school_calendar_days` (
	`id` text PRIMARY KEY NOT NULL,
	`campus_id` text NOT NULL,
	`session_id` text,
	`term_id` text,
	`date` text NOT NULL,
	`kind` text DEFAULT 'school_day' NOT NULL,
	`is_school_day` integer DEFAULT true NOT NULL,
	`label` text,
	`created_by_id` text,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL,
	FOREIGN KEY (`campus_id`) REFERENCES `campuses`(`id`) ON UPDATE no action ON DELETE restrict,
	FOREIGN KEY (`session_id`) REFERENCES `academic_sessions`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`term_id`) REFERENCES `terms`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`created_by_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE set null,
	CONSTRAINT `school_calendar_days_kind_check` CHECK (`kind` IN ('school_day','holiday','weekend','exam','event','closure'))
);
--> statement-breakpoint
CREATE UNIQUE INDEX `school_calendar_days_campus_date_idx` ON `school_calendar_days` (`campus_id`,`date`);
--> statement-breakpoint
CREATE INDEX `school_calendar_days_date_idx` ON `school_calendar_days` (`date`);
--> statement-breakpoint

CREATE TABLE `report_card_templates` (
	`id` text PRIMARY KEY NOT NULL,
	`campus_id` text NOT NULL,
	`name` text NOT NULL,
	`version` integer DEFAULT 1 NOT NULL,
	`config_json` text DEFAULT '{}' NOT NULL,
	`is_active` integer DEFAULT true NOT NULL,
	`created_by_id` text,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL,
	FOREIGN KEY (`campus_id`) REFERENCES `campuses`(`id`) ON UPDATE no action ON DELETE restrict,
	FOREIGN KEY (`created_by_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE UNIQUE INDEX `report_card_templates_name_version_idx` ON `report_card_templates` (`campus_id`,`name`,`version`);
--> statement-breakpoint
CREATE INDEX `report_card_templates_active_idx` ON `report_card_templates` (`is_active`);
