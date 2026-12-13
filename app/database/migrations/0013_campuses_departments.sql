-- Phase 27 / Phase 1 foundation: campuses and departments.
--
-- Adds the multi-campus ownership root and department catalog, then
-- backfills existing campus-owned records to the seeded default campus.
-- Columns stay nullable at the database level so historical/global rows
-- remain valid; new domain writes must set campus_id in application code.
--
-- This migration intentionally scopes campus_id to foundation tables
-- (settings, academic setup, people, enrolment, documents). Later phases
-- add the same column to the tables they own, with their own backfill.

CREATE TABLE `campuses` (
	`id` text PRIMARY KEY NOT NULL,
	`name` text NOT NULL,
	`code` text NOT NULL,
	`timezone` text DEFAULT 'Africa/Lagos' NOT NULL,
	`address` text,
	`is_active` integer DEFAULT true NOT NULL,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `campuses_code_idx` ON `campuses` (`code`);
--> statement-breakpoint

CREATE TABLE `departments` (
	`id` text PRIMARY KEY NOT NULL,
	`campus_id` text NOT NULL,
	`name` text NOT NULL,
	`code` text NOT NULL,
	`is_active` integer DEFAULT true NOT NULL,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL,
	FOREIGN KEY (`campus_id`) REFERENCES `campuses`(`id`) ON UPDATE no action ON DELETE restrict
);
--> statement-breakpoint
CREATE UNIQUE INDEX `departments_campus_code_idx` ON `departments` (`campus_id`,`code`);
--> statement-breakpoint

-- Seed the default campus and the department catalog used by staff roles.
INSERT OR IGNORE INTO `campuses` (`id`, `name`, `code`, `timezone`, `address`, `is_active`, `created_at`, `updated_at`)
VALUES ('campus-main', 'Main Campus', 'MAIN', 'Africa/Lagos', NULL, true, strftime('%Y-%m-%dT%H:%M:%fZ','now'), strftime('%Y-%m-%dT%H:%M:%fZ','now'));
--> statement-breakpoint
INSERT OR IGNORE INTO `departments` (`id`, `campus_id`, `name`, `code`, `is_active`, `created_at`, `updated_at`)
VALUES
	('dept-academics', 'campus-main', 'Academics', 'ACADEMICS', true, strftime('%Y-%m-%dT%H:%M:%fZ','now'), strftime('%Y-%m-%dT%H:%M:%fZ','now')),
	('dept-administration', 'campus-main', 'Administration', 'ADMIN', true, strftime('%Y-%m-%dT%H:%M:%fZ','now'), strftime('%Y-%m-%dT%H:%M:%fZ','now')),
	('dept-finance', 'campus-main', 'Finance', 'FINANCE', true, strftime('%Y-%m-%dT%H:%M:%fZ','now'), strftime('%Y-%m-%dT%H:%M:%fZ','now')),
	('dept-security', 'campus-main', 'Security', 'SECURITY', true, strftime('%Y-%m-%dT%H:%M:%fZ','now'), strftime('%Y-%m-%dT%H:%M:%fZ','now')),
	('dept-health', 'campus-main', 'Health', 'HEALTH', true, strftime('%Y-%m-%dT%H:%M:%fZ','now'), strftime('%Y-%m-%dT%H:%M:%fZ','now')),
	('dept-library', 'campus-main', 'Library', 'LIBRARY', true, strftime('%Y-%m-%dT%H:%M:%fZ','now'), strftime('%Y-%m-%dT%H:%M:%fZ','now')),
	('dept-transport', 'campus-main', 'Transport', 'TRANSPORT', true, strftime('%Y-%m-%dT%H:%M:%fZ','now'), strftime('%Y-%m-%dT%H:%M:%fZ','now')),
	('dept-counselling', 'campus-main', 'Counselling', 'COUNSELLING', true, strftime('%Y-%m-%dT%H:%M:%fZ','now'), strftime('%Y-%m-%dT%H:%M:%fZ','now')),
	('dept-hr', 'campus-main', 'Human Resources', 'HR', true, strftime('%Y-%m-%dT%H:%M:%fZ','now'), strftime('%Y-%m-%dT%H:%M:%fZ','now')),
	('dept-it', 'campus-main', 'Information Technology', 'IT', true, strftime('%Y-%m-%dT%H:%M:%fZ','now'), strftime('%Y-%m-%dT%H:%M:%fZ','now'));
--> statement-breakpoint

-- Campus scope on foundation tables --------------------------------------
ALTER TABLE `school_settings` ADD COLUMN `campus_id` text REFERENCES `campuses`(`id`) ON UPDATE no action ON DELETE restrict;
--> statement-breakpoint
ALTER TABLE `academic_sessions` ADD COLUMN `campus_id` text REFERENCES `campuses`(`id`) ON UPDATE no action ON DELETE restrict;
--> statement-breakpoint
ALTER TABLE `classes` ADD COLUMN `campus_id` text REFERENCES `campuses`(`id`) ON UPDATE no action ON DELETE restrict;
--> statement-breakpoint
ALTER TABLE `sections` ADD COLUMN `campus_id` text REFERENCES `campuses`(`id`) ON UPDATE no action ON DELETE restrict;
--> statement-breakpoint
ALTER TABLE `subjects` ADD COLUMN `campus_id` text REFERENCES `campuses`(`id`) ON UPDATE no action ON DELETE restrict;
--> statement-breakpoint
ALTER TABLE `students` ADD COLUMN `campus_id` text REFERENCES `campuses`(`id`) ON UPDATE no action ON DELETE restrict;
--> statement-breakpoint
ALTER TABLE `parents` ADD COLUMN `campus_id` text REFERENCES `campuses`(`id`) ON UPDATE no action ON DELETE restrict;
--> statement-breakpoint
ALTER TABLE `teachers` ADD COLUMN `campus_id` text REFERENCES `campuses`(`id`) ON UPDATE no action ON DELETE restrict;
--> statement-breakpoint
ALTER TABLE `staff_profiles` ADD COLUMN `campus_id` text REFERENCES `campuses`(`id`) ON UPDATE no action ON DELETE restrict;
--> statement-breakpoint
ALTER TABLE `student_enrollments` ADD COLUMN `campus_id` text REFERENCES `campuses`(`id`) ON UPDATE no action ON DELETE restrict;
--> statement-breakpoint
ALTER TABLE `documents` ADD COLUMN `campus_id` text REFERENCES `campuses`(`id`) ON UPDATE no action ON DELETE restrict;
--> statement-breakpoint

-- Department scope (subjects belong to a department; staff may too) ------
ALTER TABLE `subjects` ADD COLUMN `department_id` text REFERENCES `departments`(`id`) ON UPDATE no action ON DELETE set null;
--> statement-breakpoint
ALTER TABLE `staff_profiles` ADD COLUMN `department_id` text REFERENCES `departments`(`id`) ON UPDATE no action ON DELETE set null;
--> statement-breakpoint

-- Backfill existing rows to the default campus ---------------------------
UPDATE `school_settings` SET `campus_id` = 'campus-main' WHERE `campus_id` IS NULL;
--> statement-breakpoint
UPDATE `academic_sessions` SET `campus_id` = 'campus-main' WHERE `campus_id` IS NULL;
--> statement-breakpoint
UPDATE `classes` SET `campus_id` = 'campus-main' WHERE `campus_id` IS NULL;
--> statement-breakpoint
UPDATE `sections` SET `campus_id` = 'campus-main' WHERE `campus_id` IS NULL;
--> statement-breakpoint
UPDATE `subjects` SET `campus_id` = 'campus-main' WHERE `campus_id` IS NULL;
--> statement-breakpoint
UPDATE `students` SET `campus_id` = 'campus-main' WHERE `campus_id` IS NULL;
--> statement-breakpoint
UPDATE `parents` SET `campus_id` = 'campus-main' WHERE `campus_id` IS NULL;
--> statement-breakpoint
UPDATE `teachers` SET `campus_id` = 'campus-main' WHERE `campus_id` IS NULL;
--> statement-breakpoint
UPDATE `staff_profiles` SET `campus_id` = 'campus-main' WHERE `campus_id` IS NULL;
--> statement-breakpoint
UPDATE `student_enrollments` SET `campus_id` = 'campus-main' WHERE `campus_id` IS NULL;
--> statement-breakpoint
UPDATE `documents` SET `campus_id` = 'campus-main' WHERE `campus_id` IS NULL;
--> statement-breakpoint

-- Lookup indexes ---------------------------------------------------------
CREATE INDEX `school_settings_campus_idx` ON `school_settings` (`campus_id`);
--> statement-breakpoint
CREATE INDEX `academic_sessions_campus_idx` ON `academic_sessions` (`campus_id`);
--> statement-breakpoint
CREATE INDEX `classes_campus_idx` ON `classes` (`campus_id`);
--> statement-breakpoint
CREATE INDEX `sections_campus_idx` ON `sections` (`campus_id`);
--> statement-breakpoint
CREATE INDEX `subjects_campus_idx` ON `subjects` (`campus_id`);
--> statement-breakpoint
CREATE INDEX `subjects_department_idx` ON `subjects` (`department_id`);
--> statement-breakpoint
CREATE INDEX `students_campus_idx` ON `students` (`campus_id`);
--> statement-breakpoint
CREATE INDEX `parents_campus_idx` ON `parents` (`campus_id`);
--> statement-breakpoint
CREATE INDEX `teachers_campus_idx` ON `teachers` (`campus_id`);
--> statement-breakpoint
CREATE INDEX `staff_profiles_campus_idx` ON `staff_profiles` (`campus_id`);
--> statement-breakpoint
CREATE INDEX `staff_profiles_department_idx` ON `staff_profiles` (`department_id`);
--> statement-breakpoint
CREATE INDEX `enrollments_campus_idx` ON `student_enrollments` (`campus_id`);
--> statement-breakpoint
CREATE INDEX `documents_campus_idx` ON `documents` (`campus_id`);
