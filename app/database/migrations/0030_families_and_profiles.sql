-- Phase 2: families, registration-form fields and one staff register.
--
-- * `families` groups siblings and their guardians into one household so
--   the school can send one combined bill per family.
-- * New pupil, parent and staff columns match the registration forms.
--   Health details and staff HR/bank details live in their own one-to-one
--   tables so ordinary directory queries never return them.
-- * Every teacher gets a linked `staff_profiles` row (the employee
--   register). Payroll, salaries and payslips already point at
--   staff_profiles, so teachers become payable without touching them.

-- Families ------------------------------------------------------------------
CREATE TABLE `families` (
	`id` text PRIMARY KEY NOT NULL,
	`family_number` text NOT NULL,
	`name` text NOT NULL,
	`address` text,
	`billing_parent_id` text,
	`preferred_channel` text CHECK (`preferred_channel` IN ('whatsapp', 'sms', 'call', 'email')),
	`preferred_language` text,
	`custody_order` integer DEFAULT 0 NOT NULL,
	`custody_notes` text,
	`messaging_consent` integer DEFAULT 0 NOT NULL,
	`fee_policy_accepted_at` text,
	`notes` text,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL,
	`deleted_at` text,
	FOREIGN KEY (`billing_parent_id`) REFERENCES `parents`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE UNIQUE INDEX `families_number_idx` ON `families` (`family_number`);
--> statement-breakpoint
CREATE INDEX `families_name_idx` ON `families` (`name`);
--> statement-breakpoint

-- Pupils --------------------------------------------------------------------
ALTER TABLE `students` ADD COLUMN `family_id` text REFERENCES `families`(`id`) ON DELETE set null;
--> statement-breakpoint
ALTER TABLE `students` ADD COLUMN `state_of_origin` text;
--> statement-breakpoint
ALTER TABLE `students` ADD COLUMN `lga` text;
--> statement-breakpoint
ALTER TABLE `students` ADD COLUMN `home_languages` text;
--> statement-breakpoint
ALTER TABLE `students` ADD COLUMN `nin` text;
--> statement-breakpoint
ALTER TABLE `students` ADD COLUMN `previous_school` text;
--> statement-breakpoint
ALTER TABLE `students` ADD COLUMN `previous_class` text;
--> statement-breakpoint
ALTER TABLE `students` ADD COLUMN `reason_for_leaving` text;
--> statement-breakpoint
ALTER TABLE `students` ADD COLUMN `portal_managed_by_parent` integer DEFAULT 0 NOT NULL;
--> statement-breakpoint
ALTER TABLE `students` ADD COLUMN `consent_photo` integer DEFAULT 0 NOT NULL;
--> statement-breakpoint
ALTER TABLE `students` ADD COLUMN `consent_excursion` integer DEFAULT 0 NOT NULL;
--> statement-breakpoint
ALTER TABLE `students` ADD COLUMN `consent_emergency_treatment` integer DEFAULT 0 NOT NULL;
--> statement-breakpoint
ALTER TABLE `students` ADD COLUMN `consents_recorded_at` text;
--> statement-breakpoint
CREATE INDEX `students_family_idx` ON `students` (`family_id`);
--> statement-breakpoint

CREATE TABLE `student_health_profiles` (
	`student_id` text PRIMARY KEY NOT NULL,
	`genotype` text,
	`allergies` text,
	`medical_conditions` text,
	`medication` text,
	`special_needs` text,
	`immunisations_up_to_date` integer,
	`doctor_name` text,
	`doctor_phone` text,
	`notes` text,
	`updated_by_id` text,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL,
	FOREIGN KEY (`student_id`) REFERENCES `students`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`updated_by_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint

CREATE TABLE `student_emergency_contacts` (
	`id` text PRIMARY KEY NOT NULL,
	`student_id` text NOT NULL,
	`name` text NOT NULL,
	`relationship` text NOT NULL,
	`phone` text NOT NULL,
	`can_collect` integer DEFAULT 0 NOT NULL,
	`sort_order` integer DEFAULT 0 NOT NULL,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL,
	FOREIGN KEY (`student_id`) REFERENCES `students`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `student_emergency_contacts_student_idx` ON `student_emergency_contacts` (`student_id`, `sort_order`);
--> statement-breakpoint

-- Parents -------------------------------------------------------------------
ALTER TABLE `parents` ADD COLUMN `family_id` text REFERENCES `families`(`id`) ON DELETE set null;
--> statement-breakpoint
ALTER TABLE `parents` ADD COLUMN `title` text;
--> statement-breakpoint
ALTER TABLE `parents` ADD COLUMN `whatsapp_phone` text;
--> statement-breakpoint
ALTER TABLE `parents` ADD COLUMN `employer` text;
--> statement-breakpoint
ALTER TABLE `parents` ADD COLUMN `employer_address` text;
--> statement-breakpoint
ALTER TABLE `parents` ADD COLUMN `staff_profile_id` text REFERENCES `staff_profiles`(`id`) ON DELETE set null;
--> statement-breakpoint
CREATE INDEX `parents_family_idx` ON `parents` (`family_id`);
--> statement-breakpoint

-- Staff register --------------------------------------------------------------
ALTER TABLE `staff_profiles` ADD COLUMN `staff_category` text DEFAULT 'non_teaching' NOT NULL CHECK (`staff_category` IN ('teaching', 'non_teaching'));
--> statement-breakpoint
ALTER TABLE `staff_profiles` ADD COLUMN `teacher_id` text REFERENCES `teachers`(`id`) ON DELETE set null;
--> statement-breakpoint
ALTER TABLE `staff_profiles` ADD COLUMN `title` text;
--> statement-breakpoint
ALTER TABLE `staff_profiles` ADD COLUMN `address` text;
--> statement-breakpoint
ALTER TABLE `staff_profiles` ADD COLUMN `whatsapp_phone` text;
--> statement-breakpoint
ALTER TABLE `staff_profiles` ADD COLUMN `employment_type` text CHECK (`employment_type` IN ('full_time', 'part_time', 'contract'));
--> statement-breakpoint
ALTER TABLE `staff_profiles` ADD COLUMN `qualification` text;
--> statement-breakpoint
ALTER TABLE `staff_profiles` ADD COLUMN `trcn_number` text;
--> statement-breakpoint
ALTER TABLE `staff_profiles` ADD COLUMN `previous_employer` text;
--> statement-breakpoint
ALTER TABLE `staff_profiles` ADD COLUMN `years_experience` integer;
--> statement-breakpoint
CREATE INDEX `staff_profiles_category_idx` ON `staff_profiles` (`staff_category`);
--> statement-breakpoint

CREATE TABLE `staff_hr_records` (
	`staff_profile_id` text PRIMARY KEY NOT NULL,
	`date_of_birth` text,
	`marital_status` text,
	`state_of_origin` text,
	`lga` text,
	`nin` text,
	`bank_name` text,
	`bank_account_name` text,
	`bank_account_number` text,
	`tin` text,
	`pension_pfa` text,
	`pension_rsa_pin` text,
	`next_of_kin_name` text,
	`next_of_kin_relationship` text,
	`next_of_kin_phone` text,
	`next_of_kin_address` text,
	`guarantor_name` text,
	`guarantor_phone` text,
	`guarantor_address` text,
	`blood_group` text,
	`genotype` text,
	`medical_notes` text,
	`updated_by_id` text,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL,
	FOREIGN KEY (`staff_profile_id`) REFERENCES `staff_profiles`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`updated_by_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint

-- Backfill: one staff register row per teacher --------------------------------
-- 1. A teacher who already has a staff profile on the same login keeps it.
UPDATE `staff_profiles`
SET `teacher_id` = (
		SELECT t.`id` FROM `teachers` t
		WHERE t.`user_id` = `staff_profiles`.`user_id`
		ORDER BY t.`created_at`
		LIMIT 1
	),
	`staff_category` = 'teaching'
WHERE `user_id` IS NOT NULL
	AND `teacher_id` IS NULL
	AND EXISTS (SELECT 1 FROM `teachers` t WHERE t.`user_id` = `staff_profiles`.`user_id`)
	AND `id` = (
		SELECT MIN(sp2.`id`) FROM `staff_profiles` sp2
		WHERE sp2.`user_id` = `staff_profiles`.`user_id`
	);
--> statement-breakpoint
-- 2. Every other teacher gets a new register row. A staff number already
--    used by a non-teaching profile gets a "-T" suffix rather than failing.
INSERT INTO `staff_profiles` (
	`id`, `user_id`, `campus_id`, `staff_number`, `first_name`, `last_name`,
	`other_names`, `job_title`, `email`, `phone`, `gender`, `hired_at`,
	`is_active`, `created_at`, `updated_at`, `deleted_at`,
	`staff_category`, `teacher_id`, `address`, `qualification`
)
SELECT
	lower(
		substr(h, 1, 8) || '-' || substr(h, 9, 4) || '-4' || substr(h, 14, 3) || '-' ||
		substr('89AB', 1 + (abs(random()) % 4), 1) || substr(h, 18, 3) || '-' || substr(h, 21, 12)
	),
	t.`user_id`, t.`campus_id`,
	CASE
		WHEN EXISTS (SELECT 1 FROM `staff_profiles` s WHERE s.`staff_number` = t.`staff_number`)
			THEN t.`staff_number` || '-T'
		ELSE t.`staff_number`
	END,
	t.`first_name`, t.`last_name`, t.`other_names`, 'Teacher', t.`email`, t.`phone`,
	t.`gender`, t.`hired_at`, t.`is_active`,
	strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), strftime('%Y-%m-%dT%H:%M:%fZ', 'now'),
	t.`deleted_at`, 'teaching', t.`id`, t.`address`, t.`qualification`
FROM (SELECT tt.*, hex(randomblob(16)) AS h FROM `teachers` tt) t
WHERE NOT EXISTS (SELECT 1 FROM `staff_profiles` s WHERE s.`teacher_id` = t.`id`);
--> statement-breakpoint
CREATE UNIQUE INDEX `staff_profiles_teacher_idx` ON `staff_profiles` (`teacher_id`) WHERE `teacher_id` IS NOT NULL;
--> statement-breakpoint

-- Permissions -------------------------------------------------------------------
INSERT OR IGNORE INTO `permissions` (`id`, `name`, `slug`, `group`, `description`, `created_at`) VALUES
	(lower(hex(randomblob(16))), 'Families › View', 'families.view', 'families', 'See family records and which pupils and guardians belong to each.', strftime('%Y-%m-%dT%H:%M:%fZ','now')),
	(lower(hex(randomblob(16))), 'Families › Manage', 'families.manage', 'families', 'Create families and add or remove pupils and guardians.', strftime('%Y-%m-%dT%H:%M:%fZ','now')),
	(lower(hex(randomblob(16))), 'Students › Health › View', 'students.health.view', 'students', 'See pupil allergies, medical conditions, medication and special needs.', strftime('%Y-%m-%dT%H:%M:%fZ','now')),
	(lower(hex(randomblob(16))), 'Students › Health › Manage', 'students.health.manage', 'students', 'Record and update pupil health details.', strftime('%Y-%m-%dT%H:%M:%fZ','now')),
	(lower(hex(randomblob(16))), 'Staff › HR records › View', 'staff.hr_records.view', 'staff', 'See staff NIN, bank, tax, pension, next of kin and guarantor details.', strftime('%Y-%m-%dT%H:%M:%fZ','now')),
	(lower(hex(randomblob(16))), 'Staff › HR records › Manage', 'staff.hr_records.manage', 'staff', 'Record and update staff HR and bank details.', strftime('%Y-%m-%dT%H:%M:%fZ','now'));
--> statement-breakpoint
INSERT OR IGNORE INTO `role_permissions` (`role_id`, `permission_id`, `created_at`)
SELECT r.`id`, p.`id`, strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
FROM `roles` r
JOIN `permissions` p ON p.`slug` IN (
	'families.view', 'families.manage',
	'students.health.view', 'students.health.manage',
	'staff.hr_records.view', 'staff.hr_records.manage'
)
WHERE r.`slug` IN ('super_admin', 'admin', 'owner');
--> statement-breakpoint
INSERT OR IGNORE INTO `role_permissions` (`role_id`, `permission_id`, `created_at`)
SELECT r.`id`, p.`id`, strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
FROM `roles` r
JOIN `permissions` p ON (
	(r.`slug` = 'nurse' AND p.`slug` IN ('students.health.view', 'students.health.manage'))
	OR (r.`slug` = 'counsellor' AND p.`slug` = 'students.health.view')
	OR (r.`slug` = 'hr_officer' AND p.`slug` IN ('staff.hr_records.view', 'staff.hr_records.manage'))
	OR (r.`slug` IN ('accountant', 'receptionist') AND p.`slug` = 'families.view')
);
