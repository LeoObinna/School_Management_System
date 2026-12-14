-- Phase 9 — staged CSV import and encrypted backup drill.
--
-- Import jobs keep the raw upload plus a per-row staging ledger so a bad
-- batch never writes domain records before it is reviewed. Backup runs
-- describe an encrypted logical snapshot stored in R2; the restore drill
-- reads the object back and records its evidence on the same row.
CREATE TABLE `import_jobs` (
	`id` text PRIMARY KEY NOT NULL,
	`target` text DEFAULT 'students' NOT NULL CHECK (`target` IN ('students')),
	`filename` text NOT NULL,
	`status` text DEFAULT 'validated' NOT NULL CHECK (`status` IN ('validated', 'committed', 'rolled_back', 'failed')),
	`source_text` text NOT NULL,
	`source_checksum` text NOT NULL,
	`total_rows` integer DEFAULT 0 NOT NULL,
	`valid_rows` integer DEFAULT 0 NOT NULL,
	`error_rows` integer DEFAULT 0 NOT NULL,
	`committed_rows` integer DEFAULT 0 NOT NULL,
	`created_by_id` text,
	`note` text,
	`committed_at` text,
	`rolled_back_at` text,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL,
	FOREIGN KEY (`created_by_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE INDEX `import_jobs_status_idx` ON `import_jobs` (`status`);
--> statement-breakpoint
CREATE INDEX `import_jobs_created_idx` ON `import_jobs` (`created_at`);
--> statement-breakpoint
CREATE TABLE `import_job_rows` (
	`id` text PRIMARY KEY NOT NULL,
	`job_id` text NOT NULL,
	`row_number` integer NOT NULL,
	`status` text NOT NULL CHECK (`status` IN ('valid', 'error', 'committed', 'rolled_back')),
	`raw_json` text NOT NULL,
	`normalized_json` text,
	`errors_json` text,
	`created_record_id` text,
	`created_at` text NOT NULL,
	FOREIGN KEY (`job_id`) REFERENCES `import_jobs`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `import_job_rows_job_row_idx` ON `import_job_rows` (`job_id`, `row_number`);
--> statement-breakpoint
CREATE INDEX `import_job_rows_job_status_idx` ON `import_job_rows` (`job_id`, `status`);
--> statement-breakpoint
CREATE TABLE `backup_runs` (
	`id` text PRIMARY KEY NOT NULL,
	`status` text DEFAULT 'completed' NOT NULL CHECK (`status` IN ('completed', 'verified', 'failed')),
	`trigger` text DEFAULT 'manual' NOT NULL CHECK (`trigger` IN ('manual', 'scheduled')),
	`object_key` text NOT NULL,
	`size_bytes` integer NOT NULL,
	`checksum` text NOT NULL,
	`content_checksum` text NOT NULL,
	`table_count` integer NOT NULL,
	`table_counts_json` text NOT NULL,
	`generated_at` text NOT NULL,
	`completed_at` text,
	`verified_at` text,
	`note` text,
	`error` text,
	`created_by_id` text,
	`created_at` text NOT NULL,
	FOREIGN KEY (`created_by_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE INDEX `backup_runs_status_idx` ON `backup_runs` (`status`);
--> statement-breakpoint
CREATE INDEX `backup_runs_created_idx` ON `backup_runs` (`created_at`);
