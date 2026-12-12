-- Security & safety module (requirements §5.5 / §6.3 / §6.4 / §19).
-- Staff gate attendance, student drop-off/pick-up with authorised
-- persons, visitor management, incidents and emergency head-counts.
CREATE TABLE `staff_gate_logs` (
	`id` text PRIMARY KEY NOT NULL,
	`person_type` text NOT NULL,
	`teacher_id` text,
	`staff_profile_id` text,
	`direction` text NOT NULL,
	`method` text DEFAULT 'scan' NOT NULL,
	`occurred_at` text NOT NULL,
	`recorded_by_id` text,
	`notes` text,
	`created_at` text NOT NULL,
	FOREIGN KEY (`teacher_id`) REFERENCES `teachers`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`staff_profile_id`) REFERENCES `staff_profiles`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`recorded_by_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE set null,
	CONSTRAINT `staff_gate_person_type_check` CHECK (`person_type` IN ('teacher','staff')),
	CONSTRAINT `staff_gate_direction_check` CHECK (`direction` IN ('in','out')),
	CONSTRAINT `staff_gate_method_check` CHECK (`method` IN ('scan','manual'))
);
--> statement-breakpoint
CREATE INDEX `staff_gate_person_idx` ON `staff_gate_logs` (`person_type`,`teacher_id`,`staff_profile_id`);
--> statement-breakpoint
CREATE INDEX `staff_gate_day_idx` ON `staff_gate_logs` (`occurred_at`);
--> statement-breakpoint
CREATE TABLE `pickup_authorizations` (
	`id` text PRIMARY KEY NOT NULL,
	`student_id` text NOT NULL,
	`name` text NOT NULL,
	`relationship` text NOT NULL,
	`phone` text,
	`photo_object_key` text,
	`id_document_object_key` text,
	`status` text DEFAULT 'pending' NOT NULL,
	`is_one_time` integer DEFAULT false NOT NULL,
	`access_code` text,
	`valid_from` text,
	`valid_until` text,
	`created_by_id` text,
	`verified_by_id` text,
	`verified_at` text,
	`notes` text,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL,
	FOREIGN KEY (`student_id`) REFERENCES `students`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`created_by_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE set null,
	FOREIGN KEY (`verified_by_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE set null,
	CONSTRAINT `pickup_auth_status_check` CHECK (`status` IN ('pending','approved','rejected','revoked'))
);
--> statement-breakpoint
CREATE INDEX `pickup_auth_student_idx` ON `pickup_authorizations` (`student_id`);
--> statement-breakpoint
CREATE INDEX `pickup_auth_status_idx` ON `pickup_authorizations` (`status`);
--> statement-breakpoint
CREATE TABLE `student_gate_logs` (
	`id` text PRIMARY KEY NOT NULL,
	`student_id` text NOT NULL,
	`direction` text NOT NULL,
	`method` text DEFAULT 'scan' NOT NULL,
	`occurred_at` text NOT NULL,
	`recorded_by_id` text,
	`pickup_authorization_id` text,
	`notes` text,
	`created_at` text NOT NULL,
	FOREIGN KEY (`student_id`) REFERENCES `students`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`recorded_by_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE set null,
	FOREIGN KEY (`pickup_authorization_id`) REFERENCES `pickup_authorizations`(`id`) ON UPDATE no action ON DELETE set null,
	CONSTRAINT `student_gate_direction_check` CHECK (`direction` IN ('in','out')),
	CONSTRAINT `student_gate_method_check` CHECK (`method` IN ('scan','manual'))
);
--> statement-breakpoint
CREATE INDEX `student_gate_student_idx` ON `student_gate_logs` (`student_id`,`occurred_at`);
--> statement-breakpoint
CREATE INDEX `student_gate_day_idx` ON `student_gate_logs` (`occurred_at`);
--> statement-breakpoint
CREATE TABLE `visitor_logs` (
	`id` text PRIMARY KEY NOT NULL,
	`visitor_name` text NOT NULL,
	`phone` text,
	`organization` text,
	`purpose` text NOT NULL,
	`host_name` text,
	`badge_number` text,
	`photo_object_key` text,
	`status` text DEFAULT 'on_site' NOT NULL,
	`check_in_at` text NOT NULL,
	`check_out_at` text,
	`recorded_by_id` text,
	`notes` text,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL,
	FOREIGN KEY (`recorded_by_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE set null,
	CONSTRAINT `visitor_logs_status_check` CHECK (`status` IN ('on_site','departed'))
);
--> statement-breakpoint
CREATE INDEX `visitor_logs_status_idx` ON `visitor_logs` (`status`);
--> statement-breakpoint
CREATE INDEX `visitor_logs_checkin_idx` ON `visitor_logs` (`check_in_at`);
--> statement-breakpoint
CREATE TABLE `incident_reports` (
	`id` text PRIMARY KEY NOT NULL,
	`title` text NOT NULL,
	`description` text NOT NULL,
	`severity` text DEFAULT 'medium' NOT NULL,
	`status` text DEFAULT 'open' NOT NULL,
	`occurred_at` text NOT NULL,
	`location` text,
	`student_id` text,
	`staff_profile_id` text,
	`photo_object_key` text,
	`reported_by_id` text,
	`escalated` integer DEFAULT false NOT NULL,
	`resolution_notes` text,
	`resolved_at` text,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL,
	FOREIGN KEY (`student_id`) REFERENCES `students`(`id`) ON UPDATE no action ON DELETE set null,
	FOREIGN KEY (`staff_profile_id`) REFERENCES `staff_profiles`(`id`) ON UPDATE no action ON DELETE set null,
	FOREIGN KEY (`reported_by_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE set null,
	CONSTRAINT `incident_severity_check` CHECK (`severity` IN ('low','medium','high','critical')),
	CONSTRAINT `incident_status_check` CHECK (`status` IN ('open','investigating','resolved'))
);
--> statement-breakpoint
CREATE INDEX `incident_reports_status_idx` ON `incident_reports` (`status`,`severity`);
--> statement-breakpoint
CREATE INDEX `incident_reports_day_idx` ON `incident_reports` (`occurred_at`);
--> statement-breakpoint
CREATE TABLE `emergency_alerts` (
	`id` text PRIMARY KEY NOT NULL,
	`type` text NOT NULL,
	`message` text NOT NULL,
	`status` text DEFAULT 'active' NOT NULL,
	`started_by_id` text,
	`started_at` text NOT NULL,
	`resolved_by_id` text,
	`resolved_at` text,
	`created_at` text NOT NULL,
	FOREIGN KEY (`started_by_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE set null,
	FOREIGN KEY (`resolved_by_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE set null,
	CONSTRAINT `emergency_type_check` CHECK (`type` IN ('fire','lockdown','medical','other')),
	CONSTRAINT `emergency_status_check` CHECK (`status` IN ('active','resolved'))
);
--> statement-breakpoint
CREATE INDEX `emergency_alerts_status_idx` ON `emergency_alerts` (`status`);
--> statement-breakpoint
CREATE TABLE `emergency_headcounts` (
	`id` text PRIMARY KEY NOT NULL,
	`emergency_alert_id` text NOT NULL,
	`class_id` text NOT NULL,
	`teacher_id` text,
	`expected_count` integer NOT NULL,
	`present_count` integer NOT NULL,
	`notes` text,
	`confirmed_at` text NOT NULL,
	`created_at` text NOT NULL,
	FOREIGN KEY (`emergency_alert_id`) REFERENCES `emergency_alerts`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`class_id`) REFERENCES `classes`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`teacher_id`) REFERENCES `teachers`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE UNIQUE INDEX `emergency_headcounts_unique_idx` ON `emergency_headcounts` (`emergency_alert_id`,`class_id`);
