-- Phase 3: termly billing, one-off charges and the Bursar / Accountant role.
--
-- * A fee structure may name one term. A structure with no term is
--   charged every term (the usual tuition case).
-- * Invoices record what kind of bill they are. Only one live term-fees
--   invoice may exist per pupil per term, so running term billing twice
--   can never double-bill a family. Voiding an invoice frees the slot.
-- * Unpaid balances stay on their original invoices (the receivable is
--   never moved); bills and statements show them as brought forward.
-- * The accountant role is merged with the bursar: it records and
--   verifies payments and raises invoices, but cannot refund or approve
--   refunds (payments.refund / payments.approve stay with the owner).

ALTER TABLE `fee_structures` ADD COLUMN `term_id` text REFERENCES `terms`(`id`) ON DELETE set null;
--> statement-breakpoint
CREATE INDEX `fee_structures_term_idx` ON `fee_structures` (`session_id`, `term_id`);
--> statement-breakpoint
ALTER TABLE `student_invoices` ADD COLUMN `kind` text DEFAULT 'manual' NOT NULL CHECK (`kind` IN ('manual', 'term_fees', 'charge', 'opening_balance'));
--> statement-breakpoint
CREATE UNIQUE INDEX `student_invoices_term_fees_idx`
	ON `student_invoices` (`student_id`, `session_id`, `term_id`)
	WHERE `kind` = 'term_fees' AND `status` <> 'void';
--> statement-breakpoint
CREATE INDEX `student_invoices_open_idx` ON `student_invoices` (`student_id`, `status`, `issue_date`);
--> statement-breakpoint

UPDATE `roles`
SET `name` = 'Bursar / Accountant',
	`description` = 'Raises term bills and one-off charges, records and verifies cash and bank-transfer payments, and issues receipts. Cannot refund payments or approve refunds.'
WHERE `slug` = 'accountant';
--> statement-breakpoint
INSERT OR IGNORE INTO `role_permissions` (`role_id`, `permission_id`, `created_at`)
SELECT r.`id`, p.`id`, strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
FROM `roles` r
JOIN `permissions` p ON p.`slug` IN (
	'students.view',
	'invoices.create',
	'invoices.update',
	'payments.record',
	'payments.verify',
	'receipts.generate'
)
WHERE r.`slug` = 'accountant';
--> statement-breakpoint
-- Databases seeded before the catalogue tightened the accountant role
-- still carry fee-structure and discount management (seeds only add
-- grants). Take those away, together with refunds and approvals, so the
-- bursar matches the catalogue: fee structures and discounts stay with
-- the owner/admin, who also approve them.
DELETE FROM `role_permissions`
WHERE `role_id` IN (SELECT `id` FROM `roles` WHERE `slug` = 'accountant')
	AND `permission_id` IN (
		SELECT `id` FROM `permissions` WHERE `slug` IN (
			'fees.manage_structure',
			'fees.discounts.manage',
			'fees.approve',
			'payments.refund',
			'payments.approve'
		)
	);
