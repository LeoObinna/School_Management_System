-- Phase 3: gate-aware attendance, derived class positions and the shared
-- approval trail for exam papers, result publications and report cards.
--
-- Every statement is additive: existing attendance, result and report
-- card rows keep their current behaviour (teacher-source records, no
-- position, no approval linkage) until the new flows are used.

ALTER TABLE `attendance_records` ADD COLUMN `source` text DEFAULT 'teacher' NOT NULL;
--> statement-breakpoint
ALTER TABLE `attendance_records` ADD COLUMN `pre_marked_at` text;
--> statement-breakpoint
ALTER TABLE `attendance_records` ADD COLUMN `revised_at` text;
--> statement-breakpoint
ALTER TABLE `attendance_records` ADD COLUMN `revised_by_id` text REFERENCES `teachers`(`id`) ON UPDATE no action ON DELETE set null;
--> statement-breakpoint

ALTER TABLE `exams` ADD COLUMN `approval_request_id` text REFERENCES `approval_requests`(`id`) ON UPDATE no action ON DELETE set null;
--> statement-breakpoint
ALTER TABLE `exams` ADD COLUMN `paper_released_at` text;
--> statement-breakpoint
UPDATE `exams`
SET `paper_released_at` = COALESCE(`moderated_at`, `updated_at`)
WHERE `moderation_status` = 'approved' AND `paper_released_at` IS NULL;
--> statement-breakpoint

ALTER TABLE `result_publications` ADD COLUMN `approval_request_id` text REFERENCES `approval_requests`(`id`) ON UPDATE no action ON DELETE set null;
--> statement-breakpoint

ALTER TABLE `report_cards` ADD COLUMN `position` integer;
--> statement-breakpoint
ALTER TABLE `report_cards` ADD COLUMN `position_out_of` integer;
--> statement-breakpoint
ALTER TABLE `report_cards` ADD COLUMN `approval_request_id` text REFERENCES `approval_requests`(`id`) ON UPDATE no action ON DELETE set null;
--> statement-breakpoint

CREATE INDEX `attendance_records_source_idx` ON `attendance_records` (`attendance_session_id`,`source`);
--> statement-breakpoint
CREATE INDEX `exams_approval_request_idx` ON `exams` (`approval_request_id`);
--> statement-breakpoint
CREATE INDEX `result_publications_approval_request_idx` ON `result_publications` (`approval_request_id`);
--> statement-breakpoint
CREATE INDEX `report_cards_approval_request_idx` ON `report_cards` (`approval_request_id`);
