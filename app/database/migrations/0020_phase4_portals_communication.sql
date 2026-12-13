-- Phase 4: parent/student portals, guardian permissions, notification
-- engine (in-app/email/SMS/push), typed announcement targeting and
-- complaints/helpdesk.
--
-- Additive except for `notification_deliveries`, which is rebuilt so its
-- CHECK constraints accept the new `push` channel/provider and gain an
-- idempotency key. Existing rows are copied unchanged.

-- ---------------------------------------------------------------------------
-- Announcement targets (§5.8) — typed narrowing of a publication
-- ---------------------------------------------------------------------------
CREATE TABLE `announcement_targets` (
	`id` text PRIMARY KEY NOT NULL,
	`announcement_id` text NOT NULL,
	`target_type` text NOT NULL CHECK (`target_type` IN ('public', 'all_parents', 'class', 'section', 'department', 'staff', 'user')),
	`target_id` text,
	`created_at` text NOT NULL,
	FOREIGN KEY (`announcement_id`) REFERENCES `announcements`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `announcement_targets_announcement_idx` ON `announcement_targets` (`announcement_id`);
--> statement-breakpoint

-- ---------------------------------------------------------------------------
-- Notification requests (§5.8) — one idempotent row per source event
-- ---------------------------------------------------------------------------
CREATE TABLE `notification_requests` (
	`id` text PRIMARY KEY NOT NULL,
	`event` text NOT NULL,
	`template` text NOT NULL,
	`audience` text CHECK (`audience` IN ('all', 'staff', 'teachers', 'students', 'parents', 'admins')),
	`channels` text NOT NULL,
	`idempotency_key` text NOT NULL,
	`source_id` text,
	`status` text NOT NULL DEFAULT 'pending' CHECK (`status` IN ('pending', 'completed', 'partial', 'failed')),
	`recipient_count` integer NOT NULL DEFAULT 0,
	`error_message` text,
	`created_at` text NOT NULL,
	`processed_at` text
);
--> statement-breakpoint
CREATE UNIQUE INDEX `notification_requests_idempotency_uidx` ON `notification_requests` (`idempotency_key`);
--> statement-breakpoint
CREATE INDEX `notification_requests_status_idx` ON `notification_requests` (`status`, `created_at`);
--> statement-breakpoint

-- ---------------------------------------------------------------------------
-- Push subscriptions (§5.8) — endpoints are never logged
-- ---------------------------------------------------------------------------
CREATE TABLE `push_subscriptions` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`endpoint` text NOT NULL,
	`p256dh` text NOT NULL,
	`auth` text NOT NULL,
	`user_agent` text,
	`expires_at` text,
	`revoked_at` text,
	`last_used_at` text,
	`created_at` text NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `push_subscriptions_user_idx` ON `push_subscriptions` (`user_id`, `revoked_at`);
--> statement-breakpoint
CREATE UNIQUE INDEX `push_subscriptions_endpoint_uidx` ON `push_subscriptions` (`endpoint`);
--> statement-breakpoint

-- ---------------------------------------------------------------------------
-- Notification deliveries — rebuilt for the push channel + idempotency
-- ---------------------------------------------------------------------------
CREATE TABLE `notification_deliveries_new` (
	`id` text PRIMARY KEY NOT NULL,
	`notification_id` text,
	`channel` text NOT NULL CHECK (`channel` IN ('email', 'sms', 'push')),
	`recipient_address` text NOT NULL,
	`provider` text NOT NULL CHECK (`provider` IN ('resend', 'termii', 'push')),
	`provider_message_id` text,
	`status` text NOT NULL DEFAULT 'pending' CHECK (`status` IN ('pending', 'sent', 'bounced', 'failed')),
	`sent_at` text,
	`error_message` text,
	`idempotency_key` text,
	`created_at` text NOT NULL,
	FOREIGN KEY (`notification_id`) REFERENCES `notifications`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
INSERT INTO `notification_deliveries_new`
	(`id`, `notification_id`, `channel`, `recipient_address`, `provider`, `provider_message_id`, `status`, `sent_at`, `error_message`, `created_at`)
	SELECT `id`, `notification_id`, `channel`, `recipient_address`, `provider`, `provider_message_id`, `status`, `sent_at`, `error_message`, `created_at`
	FROM `notification_deliveries`;
--> statement-breakpoint
DROP TABLE `notification_deliveries`;
--> statement-breakpoint
ALTER TABLE `notification_deliveries_new` RENAME TO `notification_deliveries`;
--> statement-breakpoint
CREATE INDEX `notification_deliveries_notification_channel_idx` ON `notification_deliveries` (`notification_id`, `channel`);
--> statement-breakpoint
CREATE INDEX `notification_deliveries_recipient_created_idx` ON `notification_deliveries` (`recipient_address`, `created_at`);
--> statement-breakpoint
CREATE UNIQUE INDEX `notification_deliveries_idempotency_uidx` ON `notification_deliveries` (`idempotency_key`) WHERE `idempotency_key` IS NOT NULL;
--> statement-breakpoint

-- ---------------------------------------------------------------------------
-- Helpdesk tickets and thread (§5.8)
-- ---------------------------------------------------------------------------
CREATE TABLE `helpdesk_tickets` (
	`id` text PRIMARY KEY NOT NULL,
	`kind` text NOT NULL DEFAULT 'support' CHECK (`kind` IN ('complaint', 'support', 'request', 'enquiry')),
	`subject` text NOT NULL,
	`requester_user_id` text NOT NULL,
	`requester_student_id` text,
	`department_id` text,
	`assignee_user_id` text,
	`priority` text NOT NULL DEFAULT 'normal' CHECK (`priority` IN ('low', 'normal', 'high', 'urgent')),
	`status` text NOT NULL DEFAULT 'open' CHECK (`status` IN ('open', 'in_progress', 'awaiting_requester', 'resolved', 'closed')),
	`resolved_at` text,
	`closed_at` text,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL,
	FOREIGN KEY (`requester_user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`requester_student_id`) REFERENCES `students`(`id`) ON UPDATE no action ON DELETE set null,
	FOREIGN KEY (`department_id`) REFERENCES `departments`(`id`) ON UPDATE no action ON DELETE set null,
	FOREIGN KEY (`assignee_user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE INDEX `helpdesk_tickets_status_idx` ON `helpdesk_tickets` (`status`, `created_at`);
--> statement-breakpoint
CREATE INDEX `helpdesk_tickets_requester_idx` ON `helpdesk_tickets` (`requester_user_id`, `status`);
--> statement-breakpoint
CREATE INDEX `helpdesk_tickets_assignee_idx` ON `helpdesk_tickets` (`assignee_user_id`);
--> statement-breakpoint

CREATE TABLE `helpdesk_messages` (
	`id` text PRIMARY KEY NOT NULL,
	`ticket_id` text NOT NULL,
	`author_user_id` text,
	`body` text NOT NULL,
	`is_internal` integer NOT NULL DEFAULT 0,
	`created_at` text NOT NULL,
	FOREIGN KEY (`ticket_id`) REFERENCES `helpdesk_tickets`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`author_user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE INDEX `helpdesk_messages_ticket_idx` ON `helpdesk_messages` (`ticket_id`, `created_at`);
