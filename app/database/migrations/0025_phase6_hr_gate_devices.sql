-- Phase 6 — HR contracts, gate devices and offline device sync.
--
-- Contracts are the payroll-facing employment record; approval is a
-- separate transition from drafting. Gate devices authenticate with a
-- hashed token and replay offline movements idempotently through the
-- unique (device_id, client_event_id) key.

CREATE TABLE `staff_contracts` (
	`id` text PRIMARY KEY NOT NULL,
	`person_type` text NOT NULL CHECK (`person_type` IN ('teacher', 'staff')),
	`teacher_id` text,
	`staff_profile_id` text,
	`contract_number` text NOT NULL,
	`contract_type` text DEFAULT 'permanent' NOT NULL CHECK (`contract_type` IN ('permanent', 'fixed_term', 'part_time', 'probation', 'internship', 'volunteer')),
	`job_title` text NOT NULL,
	`department` text,
	`start_date` text NOT NULL,
	`end_date` text,
	`salary_amount` integer DEFAULT 0 NOT NULL,
	`currency` text DEFAULT 'NGN' NOT NULL,
	`status` text DEFAULT 'draft' NOT NULL CHECK (`status` IN ('draft', 'pending_approval', 'active', 'rejected', 'terminated', 'expired')),
	`terms` text,
	`signed_at` text,
	`approved_by_id` text,
	`approved_at` text,
	`rejected_reason` text,
	`terminated_at` text,
	`termination_reason` text,
	`created_by_id` text,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL,
	FOREIGN KEY (`teacher_id`) REFERENCES `teachers`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`staff_profile_id`) REFERENCES `staff_profiles`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`approved_by_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE set null,
	FOREIGN KEY (`created_by_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE UNIQUE INDEX `staff_contracts_number_idx` ON `staff_contracts` (`contract_number`);
--> statement-breakpoint
CREATE INDEX `staff_contracts_person_idx` ON `staff_contracts` (`person_type`, `teacher_id`, `staff_profile_id`);
--> statement-breakpoint
CREATE INDEX `staff_contracts_status_idx` ON `staff_contracts` (`status`);
--> statement-breakpoint
CREATE TABLE `gate_devices` (
	`id` text PRIMARY KEY NOT NULL,
	`name` text NOT NULL,
	`location` text,
	`serial_number` text,
	`status` text DEFAULT 'active' NOT NULL CHECK (`status` IN ('active', 'revoked')),
	`token_hash` text NOT NULL,
	`token_prefix` text NOT NULL,
	`last_seen_at` text,
	`registered_by_id` text,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL,
	FOREIGN KEY (`registered_by_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE INDEX `gate_devices_status_idx` ON `gate_devices` (`status`);
--> statement-breakpoint
CREATE UNIQUE INDEX `gate_devices_serial_idx` ON `gate_devices` (`serial_number`);
--> statement-breakpoint
CREATE TABLE `gate_sync_events` (
	`id` text PRIMARY KEY NOT NULL,
	`device_id` text NOT NULL,
	`client_event_id` text NOT NULL,
	`event_type` text NOT NULL CHECK (`event_type` IN ('student_gate', 'staff_gate')),
	`status` text NOT NULL CHECK (`status` IN ('accepted', 'conflict', 'rejected', 'duplicate')),
	`direction` text NOT NULL CHECK (`direction` IN ('in', 'out')),
	`method` text DEFAULT 'scan' NOT NULL CHECK (`method` IN ('scan', 'manual')),
	`staff_person_type` text CHECK (`staff_person_type` IN ('teacher', 'staff')),
	`student_id` text,
	`teacher_id` text,
	`staff_profile_id` text,
	`occurred_at` text NOT NULL,
	`reason` text,
	`payload_json` text NOT NULL,
	`processed_at` text NOT NULL,
	`created_at` text NOT NULL,
	FOREIGN KEY (`device_id`) REFERENCES `gate_devices`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`student_id`) REFERENCES `students`(`id`) ON UPDATE no action ON DELETE set null,
	FOREIGN KEY (`teacher_id`) REFERENCES `teachers`(`id`) ON UPDATE no action ON DELETE set null,
	FOREIGN KEY (`staff_profile_id`) REFERENCES `staff_profiles`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE UNIQUE INDEX `gate_sync_events_replay_idx` ON `gate_sync_events` (`device_id`, `client_event_id`);
--> statement-breakpoint
CREATE INDEX `gate_sync_events_device_idx` ON `gate_sync_events` (`device_id`, `processed_at`);
--> statement-breakpoint
CREATE INDEX `gate_sync_events_status_idx` ON `gate_sync_events` (`status`);
