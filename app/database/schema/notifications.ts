/**
 * Phase 17: external notification delivery tracking, per-user notification
 * preferences, and newsletter subscriptions.
 *
 * `notification_deliveries` logs every email/SMS attempt (one row per
 * channel per notification). `user_notification_preferences` stores
 * opt-in/opt-out flags per event type. `newsletter_subscriptions` is a
 * public list independent of portal accounts (used by Phase 18 website).
 */
import {
  sqliteTable,
  text,
  integer,
  index,
  uniqueIndex,
} from 'drizzle-orm/sqlite-core'
import { sql } from 'drizzle-orm'
import { users } from './core'
import { notifications } from './communication'
import {
  audienceEnum,
  deliveryChannelEnum,
  deliveryStatusEnum,
  deliveryProviderEnum,
  subscriptionStatusEnum,
  notificationRequestStatusEnum,
} from './enums'

// ---------------------------------------------------------------------------
// Notification delivery log — one row per external channel attempt
// ---------------------------------------------------------------------------
export const notificationDeliveries = sqliteTable(
  'notification_deliveries',
  {
    id: text('id')
      .primaryKey()
      .$defaultFn(() => crypto.randomUUID()),
    // Nullable: standalone sends (e.g. test email) have no linked in-app row.
    notificationId: text('notification_id').references(
      () => notifications.id,
      { onDelete: 'set null' },
    ),
    channel: deliveryChannelEnum('channel').notNull(),
    recipientAddress: text('recipient_address').notNull(), // email or phone
    provider: deliveryProviderEnum('provider').notNull(),
    providerMessageId: text('provider_message_id'),
    status: deliveryStatusEnum('status').default('pending').notNull(),
    sentAt: text('sent_at'),
    errorMessage: text('error_message'),
    // Phase 4: one row per (request, channel, recipient). The partial
    // unique index makes at-least-once channel dispatch idempotent while
    // legacy rows (null key) keep their history.
    idempotencyKey: text('idempotency_key'),
    createdAt: text('created_at')
      .$defaultFn(() => new Date().toISOString())
      .notNull(),
  },
  (t) => ({
    notificationChannelIdx: index(
      'notification_deliveries_notification_channel_idx',
    ).on(t.notificationId, t.channel),
    recipientCreatedIdx: index(
      'notification_deliveries_recipient_created_idx',
    ).on(t.recipientAddress, t.createdAt),
    idempotencyIdx: uniqueIndex(
      'notification_deliveries_idempotency_uidx',
    )
      .on(t.idempotencyKey)
      .where(sql`idempotency_key IS NOT NULL`),
  }),
)

// ---------------------------------------------------------------------------
// Notification requests (Phase 4 — event → channels, idempotent, §5.8)
// ---------------------------------------------------------------------------
export const notificationRequests = sqliteTable(
  'notification_requests',
  {
    id: text('id')
      .primaryKey()
      .$defaultFn(() => crypto.randomUUID()),
    /** Source event, e.g. `announcement.published`. */
    event: text('event').notNull(),
    /** Template used for the rendered copy. */
    template: text('template').notNull(),
    audience: audienceEnum('audience'),
    /** JSON array of requested channels: in_app/email/sms/push. */
    channels: text('channels').notNull(),
    /** Event + source record; redelivery cannot create a second request. */
    idempotencyKey: text('idempotency_key').notNull(),
    sourceId: text('source_id'),
    status: notificationRequestStatusEnum('status')
      .default('pending')
      .notNull(),
    recipientCount: integer('recipient_count').default(0).notNull(),
    errorMessage: text('error_message'),
    createdAt: text('created_at')
      .$defaultFn(() => new Date().toISOString())
      .notNull(),
    processedAt: text('processed_at'),
  },
  (t) => ({
    idempotencyIdx: uniqueIndex(
      'notification_requests_idempotency_uidx',
    ).on(t.idempotencyKey),
    statusIdx: index('notification_requests_status_idx').on(
      t.status,
      t.createdAt,
    ),
  }),
)

// ---------------------------------------------------------------------------
// Push subscriptions (Phase 4 — device endpoints, §5.8)
// ---------------------------------------------------------------------------
export const pushSubscriptions = sqliteTable(
  'push_subscriptions',
  {
    id: text('id')
      .primaryKey()
      .$defaultFn(() => crypto.randomUUID()),
    userId: text('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    /** Browser push endpoint. Never written to audit/log output. */
    endpoint: text('endpoint').notNull(),
    /** P-256 public key (base64url) from the subscription. */
    p256dh: text('p256dh').notNull(),
    /** 16-byte auth secret (base64url) from the subscription. */
    auth: text('auth').notNull(),
    userAgent: text('user_agent'),
    expiresAt: text('expires_at'),
    revokedAt: text('revoked_at'),
    lastUsedAt: text('last_used_at'),
    createdAt: text('created_at')
      .$defaultFn(() => new Date().toISOString())
      .notNull(),
  },
  (t) => ({
    userIdx: index('push_subscriptions_user_idx').on(t.userId, t.revokedAt),
    endpointIdx: uniqueIndex('push_subscriptions_endpoint_uidx').on(t.endpoint),
  }),
)

// ---------------------------------------------------------------------------
// Per-user notification preferences
// ---------------------------------------------------------------------------
export const userNotificationPreferences = sqliteTable(
  'user_notification_preferences',
  {
    userId: text('user_id')
      .primaryKey()
      .references(() => users.id, { onDelete: 'cascade' }),
    announcementEmail: integer('announcement_email', { mode: 'boolean' })
      .default(true)
      .notNull(),
    feeReminderEmail: integer('fee_reminder_email', { mode: 'boolean' })
      .default(true)
      .notNull(),
    resultPublishedEmail: integer('result_published_email', {
      mode: 'boolean',
    })
      .default(true)
      .notNull(),
    paymentReceiptEmail: integer('payment_receipt_email', { mode: 'boolean' })
      .default(true)
      .notNull(),
    urgentSms: integer('urgent_sms', { mode: 'boolean' })
      .default(true)
      .notNull(),
    updatedAt: text('updated_at')
      .$defaultFn(() => new Date().toISOString())
      .notNull(),
  },
)

// ---------------------------------------------------------------------------
// Newsletter subscriptions (public, independent of portal accounts)
// ---------------------------------------------------------------------------
export const newsletterSubscriptions = sqliteTable(
  'newsletter_subscriptions',
  {
    id: text('id')
      .primaryKey()
      .$defaultFn(() => crypto.randomUUID()),
    email: text('email').notNull(),
    name: text('name'),
    status: subscriptionStatusEnum('status').default('subscribed').notNull(),
    subscribedAt: text('subscribed_at'),
    unsubscribedAt: text('unsubscribed_at'),
    createdAt: text('created_at')
      .$defaultFn(() => new Date().toISOString())
      .notNull(),
    updatedAt: text('updated_at')
      .$defaultFn(() => new Date().toISOString())
      .notNull(),
  },
  (t) => ({
    emailIdx: uniqueIndex('newsletter_subscriptions_email_idx').on(t.email),
  }),
)
