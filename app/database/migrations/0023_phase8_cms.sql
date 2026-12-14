-- Phase 8 — versioned website CMS pages.
--
-- The public site keeps its portal-fed news/events/gallery sections; this
-- adds editor-managed marketing pages with an append-only version ledger.
-- Sections cover: about, admissions information and policy pages.
CREATE TABLE `cms_pages` (
	`id` text PRIMARY KEY NOT NULL,
	`slug` text NOT NULL,
	`title` text NOT NULL,
	`summary` text,
	`body` text NOT NULL,
	`seo_title` text,
	`seo_description` text,
	`status` text DEFAULT 'draft' NOT NULL CHECK (`status` IN ('draft', 'scheduled', 'published', 'archived')),
	`published_at` text,
	`scheduled_for` text,
	`version` integer DEFAULT 1 NOT NULL,
	`show_in_nav` integer DEFAULT 0 NOT NULL,
	`nav_label` text,
	`sort_order` integer DEFAULT 0 NOT NULL,
	`created_by_id` text,
	`updated_by_id` text,
	`published_by_id` text,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL,
	FOREIGN KEY (`created_by_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE set null,
	FOREIGN KEY (`updated_by_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE set null,
	FOREIGN KEY (`published_by_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE UNIQUE INDEX `cms_pages_slug_idx` ON `cms_pages` (`slug`);
--> statement-breakpoint
CREATE INDEX `cms_pages_status_idx` ON `cms_pages` (`status`);
--> statement-breakpoint
CREATE INDEX `cms_pages_nav_idx` ON `cms_pages` (`show_in_nav`, `sort_order`);
--> statement-breakpoint

-- ---------------------------------------------------------------------------
-- Append-only content snapshots
-- ---------------------------------------------------------------------------
CREATE TABLE `cms_page_versions` (
	`id` text PRIMARY KEY NOT NULL,
	`page_id` text NOT NULL,
	`version` integer NOT NULL,
	`title` text NOT NULL,
	`summary` text,
	`body` text NOT NULL,
	`seo_title` text,
	`seo_description` text,
	`status` text DEFAULT 'draft' NOT NULL CHECK (`status` IN ('draft', 'scheduled', 'published', 'archived')),
	`created_by_id` text,
	`created_at` text NOT NULL,
	FOREIGN KEY (`page_id`) REFERENCES `cms_pages`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`created_by_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE UNIQUE INDEX `cms_page_versions_page_version_idx` ON `cms_page_versions` (`page_id`, `version`);
--> statement-breakpoint
CREATE INDEX `cms_page_versions_created_idx` ON `cms_page_versions` (`page_id`, `created_at`);
--> statement-breakpoint
-- History is immutable: no snapshot may ever be rewritten.
CREATE TRIGGER `cms_page_versions_no_update`
BEFORE UPDATE ON `cms_page_versions`
BEGIN
	SELECT RAISE(ABORT, 'cms_page_versions rows are immutable');
END;
--> statement-breakpoint
-- Snapshots may only disappear with their parent page (FK cascade removes
-- the parent first, so this EXISTS check is then false).
CREATE TRIGGER `cms_page_versions_no_delete`
BEFORE DELETE ON `cms_page_versions`
WHEN EXISTS (SELECT 1 FROM `cms_pages` WHERE `id` = OLD.`page_id`)
BEGIN
	SELECT RAISE(ABORT, 'cms_page_versions rows are immutable');
END;
