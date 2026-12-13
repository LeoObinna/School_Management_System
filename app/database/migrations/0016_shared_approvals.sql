-- Phase 27 / Phase 1: shared approval requests and ordered steps.
--
-- One immutable proposed action (payload hash) moves through an ordered
-- sequence of approver roles. Maker and checker must be different users;
-- a changed payload invalidates the request and requires a new one.
-- Domain phases attach their own final-action handlers to an approved
-- request (fee changes, payroll, report cards, exam papers, documents).

CREATE TABLE `approval_requests` (
	`id` text PRIMARY KEY NOT NULL,
	`campus_id` text,
	`resource_type` text NOT NULL,
	`resource_id` text NOT NULL,
	`request_kind` text NOT NULL,
	`status` text DEFAULT 'pending' NOT NULL,
	`payload_hash` text NOT NULL,
	`requested_by` text NOT NULL,
	`requested_at` text NOT NULL,
	`completed_at` text,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL,
	FOREIGN KEY (`campus_id`) REFERENCES `campuses`(`id`) ON UPDATE no action ON DELETE restrict,
	FOREIGN KEY (`requested_by`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE restrict,
	CONSTRAINT `approval_requests_status_check` CHECK (`status` IN ('pending','approved','rejected','cancelled'))
);
--> statement-breakpoint
CREATE INDEX `approval_requests_resource_idx` ON `approval_requests` (`resource_type`,`resource_id`);
--> statement-breakpoint
CREATE INDEX `approval_requests_status_idx` ON `approval_requests` (`status`,`requested_at`);
--> statement-breakpoint

CREATE TABLE `approval_steps` (
	`id` text PRIMARY KEY NOT NULL,
	`request_id` text NOT NULL,
	`sequence` integer NOT NULL,
	`required_role_slug` text NOT NULL,
	`status` text DEFAULT 'pending' NOT NULL,
	`decided_by` text,
	`decided_at` text,
	`notes` text,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL,
	FOREIGN KEY (`request_id`) REFERENCES `approval_requests`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`decided_by`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE set null,
	CONSTRAINT `approval_steps_status_check` CHECK (`status` IN ('pending','approved','rejected','skipped'))
);
--> statement-breakpoint
CREATE UNIQUE INDEX `approval_steps_request_sequence_idx` ON `approval_steps` (`request_id`,`sequence`);
