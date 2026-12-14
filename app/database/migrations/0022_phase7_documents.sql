-- Phase 7 — central document lifecycle security and retention:
--   * content hash + scan gate (malware / active-content / executable)
--   * at-rest encryption marker (AES-GCM for restricted/confidential)
--   * immutable version ledger (append-only, enforced by triggers)
--   * full access audit trail (view/download/denial)
--   * guardian consent for student medical records
--   * retention classes, legal hold and secure purge log
--
-- Legacy rows default to `clean` / `none` / `standard` so the existing
-- library keeps working; new uploads set these explicitly.
ALTER TABLE `documents` ADD COLUMN `content_hash` text;
--> statement-breakpoint
ALTER TABLE `documents` ADD COLUMN `scan_status` text DEFAULT 'clean' NOT NULL CHECK (`scan_status` IN ('pending', 'clean', 'infected', 'failed'));
--> statement-breakpoint
ALTER TABLE `documents` ADD COLUMN `scan_engine` text;
--> statement-breakpoint
ALTER TABLE `documents` ADD COLUMN `scan_detail` text;
--> statement-breakpoint
ALTER TABLE `documents` ADD COLUMN `scanned_at` text;
--> statement-breakpoint
ALTER TABLE `documents` ADD COLUMN `encryption` text DEFAULT 'none' NOT NULL CHECK (`encryption` IN ('none', 'aes_gcm'));
--> statement-breakpoint
ALTER TABLE `documents` ADD COLUMN `retention_class` text DEFAULT 'standard' NOT NULL CHECK (`retention_class` IN ('standard', 'academic', 'financial', 'medical', 'permanent'));
--> statement-breakpoint
ALTER TABLE `documents` ADD COLUMN `retain_until` text;
--> statement-breakpoint
ALTER TABLE `documents` ADD COLUMN `legal_hold` integer DEFAULT 0 NOT NULL;
--> statement-breakpoint
ALTER TABLE `documents` ADD COLUMN `legal_hold_reason` text;
--> statement-breakpoint
ALTER TABLE `documents` ADD COLUMN `approval_request_id` text REFERENCES `approval_requests`(`id`) ON UPDATE no action ON DELETE set null;
--> statement-breakpoint
ALTER TABLE `documents` ADD COLUMN `purged_at` text;
--> statement-breakpoint
CREATE INDEX `documents_content_hash_idx` ON `documents` (`content_hash`);
--> statement-breakpoint
CREATE INDEX `documents_scan_status_idx` ON `documents` (`scan_status`);
--> statement-breakpoint
CREATE INDEX `documents_retain_until_idx` ON `documents` (`retain_until`);
--> statement-breakpoint

-- ---------------------------------------------------------------------------
-- Immutable version ledger
-- ---------------------------------------------------------------------------
CREATE TABLE `document_versions` (
	`id` text PRIMARY KEY NOT NULL,
	`document_id` text NOT NULL,
	`version` integer NOT NULL,
	`object_key` text NOT NULL,
	`file_name` text NOT NULL,
	`mime_type` text,
	`size_bytes` integer,
	`content_hash` text,
	`scan_status` text DEFAULT 'clean' NOT NULL CHECK (`scan_status` IN ('pending', 'clean', 'infected', 'failed')),
	`encryption` text DEFAULT 'none' NOT NULL CHECK (`encryption` IN ('none', 'aes_gcm')),
	`uploaded_by_id` text,
	`created_at` text NOT NULL,
	FOREIGN KEY (`document_id`) REFERENCES `documents`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`uploaded_by_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE UNIQUE INDEX `document_versions_document_version_idx` ON `document_versions` (`document_id`, `version`);
--> statement-breakpoint
CREATE INDEX `document_versions_content_hash_idx` ON `document_versions` (`content_hash`);
--> statement-breakpoint
-- Append-only: no row may ever be rewritten.
CREATE TRIGGER `document_versions_no_update`
BEFORE UPDATE ON `document_versions`
BEGIN
	SELECT RAISE(ABORT, 'document_versions rows are immutable');
END;
--> statement-breakpoint
-- Rows may only disappear with their parent document (FK cascade removes
-- the parent first, so this EXISTS check is then false). A standalone
-- DELETE while the document still exists is rejected.
CREATE TRIGGER `document_versions_no_delete`
BEFORE DELETE ON `document_versions`
WHEN EXISTS (SELECT 1 FROM `documents` WHERE `id` = OLD.`document_id`)
BEGIN
	SELECT RAISE(ABORT, 'document_versions rows are immutable');
END;
--> statement-breakpoint

-- ---------------------------------------------------------------------------
-- Access audit trail
-- ---------------------------------------------------------------------------
CREATE TABLE `document_access_logs` (
	`id` text PRIMARY KEY NOT NULL,
	`document_id` text,
	`document_title` text,
	`user_id` text,
	`action` text NOT NULL CHECK (`action` IN ('view', 'download', 'upload', 'version', 'submit', 'approve', 'reject', 'archive', 'consent', 'retention', 'purge')),
	`outcome` text DEFAULT 'allowed' NOT NULL CHECK (`outcome` IN ('allowed', 'denied')),
	`ip_hash` text,
	`user_agent` text,
	`detail` text,
	`created_at` text NOT NULL,
	FOREIGN KEY (`document_id`) REFERENCES `documents`(`id`) ON UPDATE no action ON DELETE set null,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE INDEX `document_access_logs_document_idx` ON `document_access_logs` (`document_id`, `created_at`);
--> statement-breakpoint
CREATE INDEX `document_access_logs_user_idx` ON `document_access_logs` (`user_id`, `created_at`);
--> statement-breakpoint
CREATE INDEX `document_access_logs_action_idx` ON `document_access_logs` (`action`);
--> statement-breakpoint

-- ---------------------------------------------------------------------------
-- Guardian consent for sensitive (medical) documents
-- ---------------------------------------------------------------------------
CREATE TABLE `document_consents` (
	`id` text PRIMARY KEY NOT NULL,
	`document_id` text NOT NULL,
	`owner_type` text DEFAULT 'student' NOT NULL,
	`owner_id` text NOT NULL,
	`guardian_user_id` text,
	`consent_type` text DEFAULT 'document_access' NOT NULL,
	`status` text DEFAULT 'granted' NOT NULL CHECK (`status` IN ('granted', 'revoked')),
	`granted_at` text,
	`revoked_at` text,
	`expires_at` text,
	`created_by_id` text,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL,
	FOREIGN KEY (`document_id`) REFERENCES `documents`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`guardian_user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE set null,
	FOREIGN KEY (`created_by_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE INDEX `document_consents_document_guardian_idx` ON `document_consents` (`document_id`, `guardian_user_id`);
--> statement-breakpoint
CREATE INDEX `document_consents_owner_idx` ON `document_consents` (`owner_type`, `owner_id`);
--> statement-breakpoint

-- ---------------------------------------------------------------------------
-- Secure purge log (bytes destroyed, metadata tombstoned)
-- ---------------------------------------------------------------------------
CREATE TABLE `document_purges` (
	`id` text PRIMARY KEY NOT NULL,
	`document_id` text NOT NULL,
	`document_title` text,
	`object_keys` text NOT NULL,
	`reason` text NOT NULL,
	`purged_by_id` text,
	`purged_at` text NOT NULL,
	`created_at` text NOT NULL,
	FOREIGN KEY (`purged_by_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE INDEX `document_purges_document_idx` ON `document_purges` (`document_id`);
--> statement-breakpoint
CREATE INDEX `document_purges_purged_at_idx` ON `document_purges` (`purged_at`);
