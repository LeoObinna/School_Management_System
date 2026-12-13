/**
 * Domain-event / outbox helpers (Phase 27).
 *
 * Authoritative mutations build their event statements with
 * {@link buildDomainEvent} and append them to the same D1 batch as the
 * business change. Queue consumers then use {@link claimDelivery} to take
 * ownership of one handler row exactly once.
 */
import { and, eq, lte, sql } from 'drizzle-orm'
import { domainEvents, eventDeliveries } from '../../database/schema'
import { runBatch, type D1BatchItem, type SmsDb } from './pagination'

export interface DomainEventInput {
  eventType: string
  aggregateType: string
  aggregateId: string
  campusId?: string | null
  /** Minimal identifiers only — never secrets or medical/custody content. */
  payload?: Record<string, unknown>
}

export interface BuiltDomainEvent {
  eventId: string
  statements: D1BatchItem[]
}

/**
 * Builds the event row plus one delivery row per handler. Duplicate
 * handler names collapse to a single row. Use inside `db.batch()`.
 */
export function buildDomainEvent(
  client: SmsDb,
  input: DomainEventInput,
  handlers: readonly string[],
): BuiltDomainEvent {
  const eventId = crypto.randomUUID()
  const now = new Date().toISOString()
  const statements: D1BatchItem[] = [
    client.insert(domainEvents).values({
      id: eventId,
      eventType: input.eventType,
      aggregateType: input.aggregateType,
      aggregateId: input.aggregateId,
      campusId: input.campusId ?? null,
      payloadJson: JSON.stringify(input.payload ?? {}),
      occurredAt: now,
      createdAt: now,
    }),
  ]
  for (const handler of new Set(handlers)) {
    statements.push(
      client.insert(eventDeliveries).values({
        eventId,
        handler,
        status: 'pending',
        availableAt: now,
        createdAt: now,
        updatedAt: now,
      }),
    )
  }
  return { eventId, statements }
}

/** Commits an event with its delivery rows in one batch. */
export async function emitDomainEvent(
  input: DomainEventInput,
  handlers: readonly string[],
): Promise<string> {
  const { db } = await import('./db')
  const built = buildDomainEvent(db, input, handlers)
  await runBatch(db, built.statements)
  return built.eventId
}

/**
 * Atomically claims a pending delivery. Returns false when another
 * consumer already claimed it or it is not yet due.
 */
export async function claimDelivery(
  eventId: string,
  handler: string,
): Promise<boolean> {
  const { db } = await import('./db')
  const now = new Date().toISOString()
  const claimed = await db
    .update(eventDeliveries)
    .set({
      status: 'processing',
      attempts: sql`${eventDeliveries.attempts} + 1`,
      updatedAt: now,
    })
    .where(
      and(
        eq(eventDeliveries.eventId, eventId),
        eq(eventDeliveries.handler, handler),
        eq(eventDeliveries.status, 'pending'),
        lte(eventDeliveries.availableAt, now),
      ),
    )
    .returning({ id: eventDeliveries.id })
  return claimed.length > 0
}

export async function completeDelivery(
  eventId: string,
  handler: string,
): Promise<void> {
  const { db } = await import('./db')
  const now = new Date().toISOString()
  await db
    .update(eventDeliveries)
    .set({ status: 'done', processedAt: now, updatedAt: now })
    .where(
      and(
        eq(eventDeliveries.eventId, eventId),
        eq(eventDeliveries.handler, handler),
      ),
    )
}

/** Records a failure and schedules a bounded retry. */
export async function failDelivery(
  eventId: string,
  handler: string,
  message: string,
  retryInSeconds = 60,
): Promise<void> {
  const { db } = await import('./db')
  const now = new Date()
  await db
    .update(eventDeliveries)
    .set({
      status: 'pending',
      lastError: message.slice(0, 500),
      availableAt: new Date(
        now.getTime() + retryInSeconds * 1000,
      ).toISOString(),
      updatedAt: now.toISOString(),
    })
    .where(
      and(
        eq(eventDeliveries.eventId, eventId),
        eq(eventDeliveries.handler, handler),
      ),
    )
}
