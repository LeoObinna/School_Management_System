-- Phone sign-in: most parents have a phone and no email.
-- A phone number identifies at most one live account.
CREATE UNIQUE INDEX IF NOT EXISTS `users_phone_live_idx`
  ON `users` (`phone`)
  WHERE `phone` IS NOT NULL AND `deleted_at` IS NULL;
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `user_invitations_phone_idx`
  ON `user_invitations` (`phone`);
--> statement-breakpoint
-- One-time sign-in codes sent by SMS. Only an HMAC of the code is kept.
CREATE TABLE `phone_login_codes` (
  `id` text PRIMARY KEY NOT NULL,
  `phone` text NOT NULL,
  `code_hash` text NOT NULL,
  `attempts` integer DEFAULT 0 NOT NULL,
  `expires_at` text NOT NULL,
  `consumed_at` text,
  `created_at` text NOT NULL
);
--> statement-breakpoint
CREATE INDEX `phone_login_codes_phone_idx`
  ON `phone_login_codes` (`phone`, `created_at`);
