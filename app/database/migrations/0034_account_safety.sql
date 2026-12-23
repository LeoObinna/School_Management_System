-- Security audit (December 2026): owner, admin, super admin, bursar /
-- accountant and security accounts must sign in with two-factor.
-- Accounts created or changed in the app already get this flag; accounts
-- created by the seed script or before the rule did not. Each such
-- account is asked to set up two-factor at its next sign-in.
-- The role list matches MFA_REQUIRED_ROLE_SLUGS in
-- shared/utils/account-authority.ts.
UPDATE `users`
SET `mfa_required` = 1,
	`updated_at` = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
WHERE `mfa_required` = 0
	AND `id` IN (
		SELECT ur.`user_id`
		FROM `user_roles` ur
		JOIN `roles` r ON r.`id` = ur.`role_id`
		WHERE r.`slug` IN ('super_admin', 'admin', 'owner', 'accountant', 'security')
	);
--> statement-breakpoint
-- The owner role holds every permission (database/seeds/catalog.ts has
-- said `owner: ALL` since 15 December 2026), but databases seeded
-- earlier kept the older, narrower grant, so the owner could not manage
-- user accounts. Owners now appoint admins and look after top accounts,
-- so bring the stored grant in line with the catalog.
INSERT OR IGNORE INTO `role_permissions` (`role_id`, `permission_id`, `created_at`)
SELECT r.`id`, p.`id`, strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
FROM `roles` r
CROSS JOIN `permissions` p
WHERE r.`slug` = 'owner';
