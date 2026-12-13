-- Phase 27 / Phase 1: identity hardening.
--
-- Adds invitations, forced first-login password change, TOTP MFA and
-- recovery codes, and the account deactivation timestamp. No existing
-- account is forced into MFA by this migration: `mfa_required` is set by
-- an administrator (or seeded policy) per account.

ALTER TABLE `users` ADD COLUMN `must_change_password` integer DEFAULT false NOT NULL;
--> statement-breakpoint
ALTER TABLE `users` ADD COLUMN `password_changed_at` text;
--> statement-breakpoint
ALTER TABLE `users` ADD COLUMN `mfa_required` integer DEFAULT false NOT NULL;
--> statement-breakpoint
ALTER TABLE `users` ADD COLUMN `mfa_enabled` integer DEFAULT false NOT NULL;
--> statement-breakpoint
ALTER TABLE `users` ADD COLUMN `locale` text DEFAULT 'en' NOT NULL;
--> statement-breakpoint
ALTER TABLE `users` ADD COLUMN `deactivated_at` text;
--> statement-breakpoint
CREATE INDEX `users_mfa_enabled_idx` ON `users` (`mfa_enabled`);
--> statement-breakpoint

CREATE TABLE `user_invitations` (
	`id` text PRIMARY KEY NOT NULL,
	`campus_id` text,
	`email` text NOT NULL,
	`phone` text,
	`token_hash` text NOT NULL,
	`expires_at` text NOT NULL,
	`accepted_at` text,
	`revoked_at` text,
	`created_by_id` text,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL,
	FOREIGN KEY (`campus_id`) REFERENCES `campuses`(`id`) ON UPDATE no action ON DELETE restrict,
	FOREIGN KEY (`created_by_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE UNIQUE INDEX `user_invitations_token_idx` ON `user_invitations` (`token_hash`);
--> statement-breakpoint
CREATE INDEX `user_invitations_email_idx` ON `user_invitations` (`email`);
--> statement-breakpoint
CREATE UNIQUE INDEX `user_invitations_pending_email_idx`
	ON `user_invitations` (`email`)
	WHERE `accepted_at` IS NULL AND `revoked_at` IS NULL;
--> statement-breakpoint

CREATE TABLE `user_invitation_roles` (
	`invitation_id` text NOT NULL,
	`role_id` text NOT NULL,
	`created_at` text NOT NULL,
	PRIMARY KEY (`invitation_id`, `role_id`),
	FOREIGN KEY (`invitation_id`) REFERENCES `user_invitations`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`role_id`) REFERENCES `roles`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint

CREATE TABLE `user_mfa_methods` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`type` text DEFAULT 'totp' NOT NULL,
	`secret_encrypted` text NOT NULL,
	`confirmed_at` text,
	`last_used_step` integer,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT `user_mfa_methods_type_check` CHECK (`type` IN ('totp'))
);
--> statement-breakpoint
CREATE UNIQUE INDEX `user_mfa_methods_user_type_idx` ON `user_mfa_methods` (`user_id`, `type`);
--> statement-breakpoint

CREATE TABLE `mfa_recovery_codes` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`code_hash` text NOT NULL,
	`used_at` text,
	`created_at` text NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `mfa_recovery_codes_user_idx` ON `mfa_recovery_codes` (`user_id`);
--> statement-breakpoint

-- Optional campus scope for a role assignment (NULL = all campuses) ------
ALTER TABLE `user_roles` ADD COLUMN `campus_id` text REFERENCES `campuses`(`id`) ON UPDATE no action ON DELETE restrict;
--> statement-breakpoint
CREATE INDEX `user_roles_campus_idx` ON `user_roles` (`campus_id`);
--> statement-breakpoint

-- Invitation permission (admin-level) -------------------------------------
INSERT OR IGNORE INTO `permissions` (`id`, `name`, `slug`, `group`, `description`, `created_at`)
VALUES (
	lower(hex(randomblob(16))),
	'Users › Invitations › Manage',
	'users.invite',
	'users',
	'Invite staff and other private-role accounts by email or SMS link.',
	strftime('%Y-%m-%dT%H:%M:%fZ','now')
);
--> statement-breakpoint
INSERT OR IGNORE INTO `role_permissions` (`role_id`, `permission_id`, `created_at`)
SELECT r.id, p.id, strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
FROM roles r
JOIN permissions p ON p.slug = 'users.invite'
WHERE r.slug IN ('admin', 'super_admin');
