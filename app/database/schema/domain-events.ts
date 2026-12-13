/**
 * Durable domain events and their per-handler outbox rows (Phase 27).
 *
 * Business mutations commit a `domain_events` row in the same D1 batch
 * as the state change. Each follow-up consumer gets an
 * `event_deliveries` row; the unique (event, handler) pair plus an
 * atomic status claim make consumers idempotent. Queue publication is a
 * retry concern, never the source of truth.
 *
 * NOTE: not to be confused with `events.ts` (public school events).
 */
import {
  sqliteTable,
  text,
  integer,
  uniqueIndex,
  index,
} from 'drizzle-orm/sqlite-core'
import { campuses } from './campus'

export const domainEvents = sqliteTable(
  'domain_events',
  {
    id: text('id')
      .primaryKey()
      .$defaultFn(() => crypto.randomUUID()),
    eventType: text('event_type').notNull(),
    aggregateType: text('aggregate_type').notNull(),
    aggregateId: text('aggregate_id').notNull(),
    campusId: text('campus_id').references(() => campuses.id, {
      onDelete: 'restrict',
    }),
    /** Minimal identifiers only — never credentials or sensitive content. */
    payloadJson: text('payload_json').default('{}').notNull(),
    occurredAt: text('occurred_at')
      .$defaultFn(() => new Date().toISOString())
      .notNull(),
    createdAt: text('created_at')
      .$defaultFn(() => new Date().toISOString())
      .notNull(),
  },
  (t) => ({
    typeIdx: index('domain_events_type_idx').on(t.eventType),
    aggregateIdx: index('domain_events_aggregate_idx').on(
      t.aggregateType,
      t.aggregateId,
    ),
  }),
)

export const eventDeliveries = sqliteTable(
  'event_deliveries',
  {
    id: text('id')
      .primaryKey()
      .$defaultFn(() => crypto.randomUUID()),
    eventId: text('event_id')
      .notNull()
      .references(() => domainEvents.id, { onDelete: 'cascade' }),
    handler: text('handler').notNull(),
    /** pending | processing | done | failed */
    status: text('status').default('pending').notNull(),
    attempts: integer('attempts').default(0).notNull(),
    availableAt: text('available_at')
      .$defaultFn(() => new Date().toISOString())
      .notNull(),
    processedAt: text('processed_at'),
    lastError: text('last_error'),
    createdAt: text('created_at')
      .$defaultFn(() => new Date().toISOString())
      .notNull(),
    updatedAt: text('updated_at')
      .$defaultFn(() => new Date().toISOString())
      .notNull(),
  },
  (t) => ({
    eventHandlerIdx: uniqueIndex('event_deliveries_event_handler_idx').on(
      t.eventId,
      t.handler,
    ),
    statusIdx: index('event_deliveries_status_idx').on(t.status, t.availableAt),
  }),
)
