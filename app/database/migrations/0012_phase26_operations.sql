-- Phase 26: operational completeness (requirements §4, §5.4, §5.5, §6,
-- §7, §8, §15, §16, §17).
--
-- Covers the remaining "partial" checklist items that are data-backed:
--   1. Account lockout after repeated failed logins (admins alerted).
--   2. Gallery videos alongside photos (one media table).
--   3. Document expiry processing marker.
--   4. Visitor pre-registration at the gate.
--   5. Scannable QR credential for pick-up authorisations.
--   6. Staff leave requests (feeds gate/payroll reconciliation).
--   7. Exam moderation + secure paper locking.
--   8. Student entry/exit lifecycle details.
--   9. New staff-leave permissions.

-- 1. Account lockout -------------------------------------------------------
ALTER TABLE `users` ADD COLUMN `failed_login_attempts` integer DEFAULT 0 NOT NULL;
--> statement-breakpoint
ALTER TABLE `users` ADD COLUMN `locked_until` text;
--> statement-breakpoint
ALTER TABLE `users` ADD COLUMN `last_failed_login_at` text;
--> statement-breakpoint
CREATE INDEX `users_locked_until_idx` ON `users` (`locked_until`);
--> statement-breakpoint

-- 2. Gallery videos --------------------------------------------------------
ALTER TABLE `gallery_images` ADD COLUMN `media_type` text DEFAULT 'image' NOT NULL;
--> statement-breakpoint
ALTER TABLE `gallery_images` ADD COLUMN `duration_seconds` integer;
--> statement-breakpoint
CREATE INDEX `gallery_images_media_type_idx` ON `gallery_images` (`media_type`);
--> statement-breakpoint

-- 3. Document expiry -------------------------------------------------------
ALTER TABLE `documents` ADD COLUMN `expiry_notified_at` text;
--> statement-breakpoint

-- 4. Visitor pre-registration ---------------------------------------------
CREATE TABLE `visitor_pre_registrations` (
	`id` text PRIMARY KEY NOT NULL,
	`visitor_name` text NOT NULL,
	`phone` text,
	`organization` text,
	`purpose` text NOT NULL,
	`host_name` text NOT NULL,
	`expected_at` text NOT NULL,
	`expected_until` text,
	`status` text DEFAULT 'expected' NOT NULL,
	`reference_code` text NOT NULL,
	`visitor_log_id` text,
	`notes` text,
	`created_by_id` text,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL,
	FOREIGN KEY (`visitor_log_id`) REFERENCES `visitor_logs`(`id`) ON UPDATE no action ON DELETE set null,
	FOREIGN KEY (`created_by_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE set null,
	CONSTRAINT `visitor_pre_reg_status_check` CHECK (`status` IN ('expected','checked_in','cancelled','no_show'))
);
--> statement-breakpoint
CREATE UNIQUE INDEX `visitor_pre_reg_code_idx` ON `visitor_pre_registrations` (`reference_code`);
--> statement-breakpoint
CREATE INDEX `visitor_pre_reg_status_idx` ON `visitor_pre_registrations` (`status`);
--> statement-breakpoint
CREATE INDEX `visitor_pre_reg_expected_idx` ON `visitor_pre_registrations` (`expected_at`);
--> statement-breakpoint

-- 5. Pick-up QR credential -------------------------------------------------
ALTER TABLE `pickup_authorizations` ADD COLUMN `qr_token` text;
--> statement-breakpoint
ALTER TABLE `pickup_authorizations` ADD COLUMN `qr_token_expires_at` text;
--> statement-breakpoint
CREATE UNIQUE INDEX `pickup_auth_qr_token_idx` ON `pickup_authorizations` (`qr_token`);
--> statement-breakpoint

-- 6. Staff leave requests --------------------------------------------------
CREATE TABLE `staff_leave_requests` (
	`id` text PRIMARY KEY NOT NULL,
	`person_type` text NOT NULL,
	`teacher_id` text,
	`staff_profile_id` text,
	`requested_by_id` text,
	`leave_type` text DEFAULT 'annual' NOT NULL,
	`start_date` text NOT NULL,
	`end_date` text NOT NULL,
	`days` integer NOT NULL,
	`reason` text NOT NULL,
	`status` text DEFAULT 'pending' NOT NULL,
	`decided_by_id` text,
	`decided_at` text,
	`decision_notes` text,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL,
	FOREIGN KEY (`teacher_id`) REFERENCES `teachers`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`staff_profile_id`) REFERENCES `staff_profiles`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`requested_by_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE set null,
	FOREIGN KEY (`decided_by_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE set null,
	CONSTRAINT `staff_leave_person_type_check` CHECK (`person_type` IN ('teacher','staff')),
	CONSTRAINT `staff_leave_type_check` CHECK (`leave_type` IN ('annual','sick','maternity','compassionate','unpaid','other')),
	CONSTRAINT `staff_leave_status_check` CHECK (`status` IN ('pending','approved','rejected','cancelled'))
);
--> statement-breakpoint
CREATE INDEX `staff_leave_status_idx` ON `staff_leave_requests` (`status`);
--> statement-breakpoint
CREATE INDEX `staff_leave_range_idx` ON `staff_leave_requests` (`start_date`,`end_date`);
--> statement-breakpoint
CREATE INDEX `staff_leave_teacher_idx` ON `staff_leave_requests` (`teacher_id`);
--> statement-breakpoint
CREATE INDEX `staff_leave_staff_idx` ON `staff_leave_requests` (`staff_profile_id`);
--> statement-breakpoint

-- 7. Exam moderation + paper locking --------------------------------------
ALTER TABLE `exams` ADD COLUMN `moderation_status` text DEFAULT 'draft' NOT NULL;
--> statement-breakpoint
ALTER TABLE `exams` ADD COLUMN `moderated_by_id` text REFERENCES `users`(`id`) ON UPDATE no action ON DELETE set null;
--> statement-breakpoint
ALTER TABLE `exams` ADD COLUMN `moderated_at` text;
--> statement-breakpoint
ALTER TABLE `exams` ADD COLUMN `moderation_notes` text;
--> statement-breakpoint
ALTER TABLE `exams` ADD COLUMN `paper_locked_at` text;
--> statement-breakpoint
ALTER TABLE `exams` ADD COLUMN `paper_locked_by_id` text REFERENCES `users`(`id`) ON UPDATE no action ON DELETE set null;
--> statement-breakpoint
CREATE INDEX `exams_moderation_idx` ON `exams` (`moderation_status`);
--> statement-breakpoint

-- 8. Student lifecycle -----------------------------------------------------
ALTER TABLE `students` ADD COLUMN `entry_type` text DEFAULT 'new' NOT NULL;
--> statement-breakpoint
ALTER TABLE `students` ADD COLUMN `exit_reason` text;
--> statement-breakpoint
ALTER TABLE `students` ADD COLUMN `exit_date` text;
--> statement-breakpoint
ALTER TABLE `students` ADD COLUMN `exit_notes` text;
--> statement-breakpoint

-- 9. Staff-leave permissions ----------------------------------------------
INSERT OR IGNORE INTO `permissions` (`id`, `name`, `slug`, `group`, `description`, `created_at`)
VALUES
	(lower(hex(randomblob(16))), 'Staff › Leave › Request', 'staff.leave.request', 'staff', 'Request personal leave.', strftime('%Y-%m-%dT%H:%M:%fZ','now')),
	(lower(hex(randomblob(16))), 'Staff › Leave › Manage', 'staff.leave.manage', 'staff', 'Approve or reject staff leave requests.', strftime('%Y-%m-%dT%H:%M:%fZ','now'));
--> statement-breakpoint
INSERT OR IGNORE INTO `role_permissions` (`role_id`, `permission_id`, `created_at`)
SELECT r.id, p.id, strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
FROM roles r
JOIN permissions p ON p.slug = 'staff.leave.request'
WHERE r.slug IN ('teacher','admin','security','owner','accountant');
--> statement-breakpoint
INSERT OR IGNORE INTO `role_permissions` (`role_id`, `permission_id`, `created_at`)
SELECT r.id, p.id, strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
FROM roles r
JOIN permissions p ON p.slug = 'staff.leave.manage'
WHERE r.slug IN ('admin','owner');
