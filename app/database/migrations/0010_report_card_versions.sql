-- Corrected report cards are immutable published versions. Existing rows
-- become version 1; only the latest unarchived version is family-visible.
DROP INDEX IF EXISTS `report_cards_unique_idx`;
--> statement-breakpoint
ALTER TABLE `report_cards` ADD `version` integer DEFAULT 1 NOT NULL;
--> statement-breakpoint
ALTER TABLE `report_cards` ADD `supersedes_id` text REFERENCES `report_cards`(`id`) ON DELETE set null;
--> statement-breakpoint
ALTER TABLE `report_cards` ADD `archived_at` text;
--> statement-breakpoint
CREATE INDEX `report_cards_history_idx` ON `report_cards` (`student_id`, `session_id`, `term_id`, `version`);
