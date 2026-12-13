-- Phase 27 / Phase 1: mandatory audit snapshots and durable outbox.
--
-- Audit rows gain campus/request scope and before/after JSON snapshots.
-- Domain events are committed with the business mutation; each handler
-- gets an idempotent delivery row. Sensitive snapshot content must be
-- redacted by the application before it reaches these columns.

ALTER TABLE `audit_logs` ADD COLUMN `campus_id` text REFERENCES `campuses`(`id`) ON UPDATE no action ON DELETE restrict;
--> statement-breakpoint
ALTER TABLE `audit_logs` ADD COLUMN `request_id` text;
--> statement-breakpoint
ALTER TABLE `audit_logs` ADD COLUMN `before_json` text;
--> statement-breakpoint
ALTER TABLE `audit_logs` ADD COLUMN `after_json` text;
--> statement-breakpoint
ALTER TABLE `audit_logs` ADD COLUMN `sensitivity` text DEFAULT 'internal' NOT NULL;
--> statement-breakpoint
CREATE INDEX `audit_logs_campus_idx` ON `audit_logs` (`campus_id`);
--> statement-breakpoint

CREATE TABLE `domain_events` (
	`id` text PRIMARY KEY NOT NULL,
	`event_type` text NOT NULL,
	`aggregate_type` text NOT NULL,
	`aggregate_id` text NOT NULL,
	`campus_id` text,
	`payload_json` text DEFAULT '{}' NOT NULL,
	`occurred_at` text NOT NULL,
	`created_at` text NOT NULL,
	FOREIGN KEY (`campus_id`) REFERENCES `campuses`(`id`) ON UPDATE no action ON DELETE restrict
);
--> statement-breakpoint
CREATE INDEX `domain_events_type_idx` ON `domain_events` (`event_type`);
--> statement-breakpoint
CREATE INDEX `domain_events_aggregate_idx` ON `domain_events` (`aggregate_type`,`aggregate_id`);
--> statement-breakpoint

CREATE TABLE `event_deliveries` (
	`id` text PRIMARY KEY NOT NULL,
	`event_id` text NOT NULL,
	`handler` text NOT NULL,
	`status` text DEFAULT 'pending' NOT NULL,
	`attempts` integer DEFAULT 0 NOT NULL,
	`available_at` text NOT NULL,
	`processed_at` text,
	`last_error` text,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL,
	FOREIGN KEY (`event_id`) REFERENCES `domain_events`(`id`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT `event_deliveries_status_check` CHECK (`status` IN ('pending','processing','done','failed'))
);
--> statement-breakpoint
CREATE UNIQUE INDEX `event_deliveries_event_handler_idx` ON `event_deliveries` (`event_id`,`handler`);
--> statement-breakpoint
CREATE INDEX `event_deliveries_status_idx` ON `event_deliveries` (`status`,`available_at`);
