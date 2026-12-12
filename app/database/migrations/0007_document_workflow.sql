-- Document lifecycle upgrade (requirements §7): confidentiality level,
-- lifecycle status, versioning, approval trail and expiry. Existing
-- rows default to internal/approved so the Phase 14B library keeps
-- working; the legacy `visibility` column is retained for compatibility.
ALTER TABLE `documents` ADD COLUMN `confidentiality_level` text DEFAULT 'internal' NOT NULL;
--> statement-breakpoint
ALTER TABLE `documents` ADD COLUMN `status` text DEFAULT 'approved' NOT NULL;
--> statement-breakpoint
ALTER TABLE `documents` ADD COLUMN `version` integer DEFAULT 1 NOT NULL;
--> statement-breakpoint
ALTER TABLE `documents` ADD COLUMN `replaces_document_id` text;
--> statement-breakpoint
ALTER TABLE `documents` ADD COLUMN `approved_by_id` text REFERENCES `users`(`id`) ON UPDATE no action ON DELETE set null;
--> statement-breakpoint
ALTER TABLE `documents` ADD COLUMN `approved_at` text;
--> statement-breakpoint
ALTER TABLE `documents` ADD COLUMN `rejection_reason` text;
--> statement-breakpoint
ALTER TABLE `documents` ADD COLUMN `expires_at` text;
--> statement-breakpoint
ALTER TABLE `documents` ADD COLUMN `submitted_at` text;
--> statement-breakpoint
CREATE INDEX `documents_status_idx` ON `documents` (`status`);
--> statement-breakpoint
CREATE INDEX `documents_confidentiality_idx` ON `documents` (`confidentiality_level`);
