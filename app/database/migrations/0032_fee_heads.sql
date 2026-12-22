-- Phase 3b: the school's unified termly bill.
--
-- * fee_heads: one school-wide list of bill rows, in the order of the
--   paper bill, grouped Termly / Annual / One-off / Others. Each head
--   carries its charging rule (section), whether discounts apply, and
--   whether its price comes from the class fee structure or from a
--   priced option (uniform size, transport route, hours of care).
-- * fee_items and invoice_items point at a head, so a pupil's history
--   ("already charged the development levy this session") survives fee
--   structure edits, which replace fee items.
-- * fee_head_options: the priced choices for option-priced heads.
-- * student_fee_selections: a pupil's chosen size or service.

CREATE TABLE `fee_heads` (
	`id` text PRIMARY KEY NOT NULL,
	`name` text NOT NULL,
	`section` text NOT NULL CHECK (`section` IN ('termly', 'annual', 'one_off', 'other')),
	`sort_order` integer DEFAULT 0 NOT NULL,
	`discountable` integer DEFAULT false NOT NULL,
	`pricing` text DEFAULT 'structure' NOT NULL CHECK (`pricing` IN ('structure', 'option')),
	`default_quantity` integer DEFAULT 1 NOT NULL,
	`is_active` integer DEFAULT true NOT NULL,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `fee_heads_name_idx` ON `fee_heads` (lower(`name`));
--> statement-breakpoint
CREATE INDEX `fee_heads_order_idx` ON `fee_heads` (`section`, `sort_order`);
--> statement-breakpoint
CREATE TABLE `fee_head_options` (
	`id` text PRIMARY KEY NOT NULL,
	`fee_head_id` text NOT NULL REFERENCES `fee_heads`(`id`) ON DELETE cascade,
	`label` text NOT NULL,
	`amount` integer NOT NULL CHECK (`amount` > 0),
	`sort_order` integer DEFAULT 0 NOT NULL,
	`is_active` integer DEFAULT true NOT NULL,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL
);
--> statement-breakpoint
CREATE INDEX `fee_head_options_head_idx` ON `fee_head_options` (`fee_head_id`, `sort_order`);
--> statement-breakpoint
CREATE TABLE `student_fee_selections` (
	`id` text PRIMARY KEY NOT NULL,
	`student_id` text NOT NULL REFERENCES `students`(`id`) ON DELETE cascade,
	`fee_head_id` text NOT NULL REFERENCES `fee_heads`(`id`) ON DELETE cascade,
	`option_id` text NOT NULL REFERENCES `fee_head_options`(`id`) ON DELETE restrict,
	`quantity` integer DEFAULT 1 NOT NULL CHECK (`quantity` BETWEEN 1 AND 99),
	`notes` text,
	`created_by_id` text REFERENCES `users`(`id`) ON DELETE set null,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `student_fee_selections_idx` ON `student_fee_selections` (`student_id`, `fee_head_id`);
--> statement-breakpoint
ALTER TABLE `fee_items` ADD COLUMN `fee_head_id` text REFERENCES `fee_heads`(`id`) ON DELETE set null;
--> statement-breakpoint
CREATE INDEX `fee_items_head_idx` ON `fee_items` (`fee_head_id`);
--> statement-breakpoint
ALTER TABLE `invoice_items` ADD COLUMN `fee_head_id` text REFERENCES `fee_heads`(`id`) ON DELETE set null;
--> statement-breakpoint
CREATE INDEX `invoice_items_head_idx` ON `invoice_items` (`fee_head_id`);
--> statement-breakpoint
-- The school's bill, as on paper (amounts are set per class in fee
-- structures, or per option for sizes and services).
INSERT INTO `fee_heads` (`id`, `name`, `section`, `sort_order`, `discountable`, `pricing`, `default_quantity`, `created_at`, `updated_at`) VALUES
	(lower(hex(randomblob(16))), 'Tuition', 'termly', 10, 1, 'structure', 1, strftime('%Y-%m-%dT%H:%M:%fZ','now'), strftime('%Y-%m-%dT%H:%M:%fZ','now')),
	(lower(hex(randomblob(16))), 'Examination fee', 'termly', 20, 0, 'structure', 1, strftime('%Y-%m-%dT%H:%M:%fZ','now'), strftime('%Y-%m-%dT%H:%M:%fZ','now')),
	(lower(hex(randomblob(16))), 'Lesson fee', 'termly', 30, 0, 'structure', 1, strftime('%Y-%m-%dT%H:%M:%fZ','now'), strftime('%Y-%m-%dT%H:%M:%fZ','now')),
	(lower(hex(randomblob(16))), 'Stationery / Materials', 'termly', 40, 0, 'structure', 1, strftime('%Y-%m-%dT%H:%M:%fZ','now'), strftime('%Y-%m-%dT%H:%M:%fZ','now')),
	(lower(hex(randomblob(16))), 'PTA Levy', 'termly', 50, 0, 'structure', 1, strftime('%Y-%m-%dT%H:%M:%fZ','now'), strftime('%Y-%m-%dT%H:%M:%fZ','now')),
	(lower(hex(randomblob(16))), 'Caution fee / First Aid', 'termly', 60, 0, 'structure', 1, strftime('%Y-%m-%dT%H:%M:%fZ','now'), strftime('%Y-%m-%dT%H:%M:%fZ','now')),
	(lower(hex(randomblob(16))), 'Special courses: ICT, Music, Dictation, French & Fine Art', 'termly', 70, 0, 'structure', 1, strftime('%Y-%m-%dT%H:%M:%fZ','now'), strftime('%Y-%m-%dT%H:%M:%fZ','now')),
	(lower(hex(randomblob(16))), 'Development levy', 'annual', 10, 0, 'structure', 1, strftime('%Y-%m-%dT%H:%M:%fZ','now'), strftime('%Y-%m-%dT%H:%M:%fZ','now')),
	(lower(hex(randomblob(16))), 'Extra-curricular', 'annual', 20, 0, 'structure', 1, strftime('%Y-%m-%dT%H:%M:%fZ','now'), strftime('%Y-%m-%dT%H:%M:%fZ','now')),
	(lower(hex(randomblob(16))), 'Party', 'annual', 30, 0, 'structure', 1, strftime('%Y-%m-%dT%H:%M:%fZ','now'), strftime('%Y-%m-%dT%H:%M:%fZ','now')),
	(lower(hex(randomblob(16))), 'Excursion', 'annual', 40, 0, 'structure', 1, strftime('%Y-%m-%dT%H:%M:%fZ','now'), strftime('%Y-%m-%dT%H:%M:%fZ','now')),
	(lower(hex(randomblob(16))), 'Form', 'one_off', 10, 0, 'structure', 1, strftime('%Y-%m-%dT%H:%M:%fZ','now'), strftime('%Y-%m-%dT%H:%M:%fZ','now')),
	(lower(hex(randomblob(16))), 'Report card', 'one_off', 20, 0, 'structure', 1, strftime('%Y-%m-%dT%H:%M:%fZ','now'), strftime('%Y-%m-%dT%H:%M:%fZ','now')),
	(lower(hex(randomblob(16))), 'School uniform', 'one_off', 30, 0, 'option', 2, strftime('%Y-%m-%dT%H:%M:%fZ','now'), strftime('%Y-%m-%dT%H:%M:%fZ','now')),
	(lower(hex(randomblob(16))), 'Sports wear', 'one_off', 40, 0, 'option', 1, strftime('%Y-%m-%dT%H:%M:%fZ','now'), strftime('%Y-%m-%dT%H:%M:%fZ','now')),
	(lower(hex(randomblob(16))), 'Cardigan', 'one_off', 50, 0, 'option', 1, strftime('%Y-%m-%dT%H:%M:%fZ','now'), strftime('%Y-%m-%dT%H:%M:%fZ','now')),
	(lower(hex(randomblob(16))), 'I.D. card', 'one_off', 60, 0, 'structure', 1, strftime('%Y-%m-%dT%H:%M:%fZ','now'), strftime('%Y-%m-%dT%H:%M:%fZ','now')),
	(lower(hex(randomblob(16))), 'Transportation', 'other', 10, 0, 'option', 1, strftime('%Y-%m-%dT%H:%M:%fZ','now'), strftime('%Y-%m-%dT%H:%M:%fZ','now')),
	(lower(hex(randomblob(16))), 'After-school care / crèche', 'other', 20, 0, 'option', 1, strftime('%Y-%m-%dT%H:%M:%fZ','now'), strftime('%Y-%m-%dT%H:%M:%fZ','now')),
	(lower(hex(randomblob(16))), 'Weekend lectures', 'other', 30, 0, 'option', 1, strftime('%Y-%m-%dT%H:%M:%fZ','now'), strftime('%Y-%m-%dT%H:%M:%fZ','now'));
--> statement-breakpoint
-- Ids in UUID v4 form (the API validates ids as UUIDs).
UPDATE `fee_heads`
SET `id` = substr(`id`, 1, 8) || '-' || substr(`id`, 9, 4) || '-4' || substr(`id`, 14, 3) || '-8' || substr(`id`, 18, 3) || '-' || substr(`id`, 21, 12)
WHERE length(`id`) = 32;
--> statement-breakpoint
-- Existing structure items named like a head are linked to it.
UPDATE `fee_items`
SET `fee_head_id` = (SELECT h.`id` FROM `fee_heads` h WHERE lower(h.`name`) = lower(trim(`fee_items`.`name`)))
WHERE `fee_head_id` IS NULL;
--> statement-breakpoint
UPDATE `invoice_items`
SET `fee_head_id` = (SELECT fi.`fee_head_id` FROM `fee_items` fi WHERE fi.`id` = `invoice_items`.`fee_item_id`)
WHERE `fee_head_id` IS NULL AND `fee_item_id` IS NOT NULL;
--> statement-breakpoint
INSERT OR IGNORE INTO `permissions` (`id`, `name`, `slug`, `group`, `description`, `created_at`)
VALUES
	(lower(hex(randomblob(16))), 'Fees › Pupil sizes & services', 'fees.selections.manage', 'fees', 'Record a pupil''s uniform sizes and sign pupils up for transport, after-school care and weekend lectures.', strftime('%Y-%m-%dT%H:%M:%fZ','now'));
--> statement-breakpoint
INSERT OR IGNORE INTO `role_permissions` (`role_id`, `permission_id`, `created_at`)
SELECT r.`id`, p.`id`, strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
FROM `roles` r
JOIN `permissions` p ON p.`slug` = 'fees.selections.manage'
WHERE r.`slug` IN ('super_admin', 'admin', 'owner', 'accountant');
