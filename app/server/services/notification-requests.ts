/**
 * Notification request engine (Phase 4, spec §5.8/§6).
 *
 * Every source event records one row before fan-out. The unique
 * `idempotency_key` (`event:sourceId`) means an at-least-once queue
 * redelivery finds the existing request instead of starting a second
 * fan-out; per-recipient rows stay protected by the existing partial
 * unique index and the delivery idempotency key.
 */
import { eq } from 'drizzle-orm'
import { notificationRequests } from '../../database/schema'
import type { NotificationChannel } from '../../shared/types'
import { serializeChannels } from '../../shared/utils/notification-request'
import type { Audience, NotificationRequestStatus } from '../../shared/types'
import type { SmsDb } from '../utils/pagination'

export interface NotificationRequestInput {
  event: string
  template: string
  audience?: Audience | null
  channels: readonly NotificationChannel[]
  /** `event:sourceId` — see buildNotificationIdempotencyKey. */
  idempotencyKey: string
  sourceId?: string | null
}

export interface RecordedNotificationRequest {
  id: string | null
  /** False when the key already existed (redelivery). */
  created: boolean
}

/**
 * Inserts the request unless its key exists. Callers proceed with
 * fan-out either way: the fan-out itself is idempotent, and returning
 * the existing id keeps the delivery bookkeeping attached to one row.
 */
export async function recordNotificationRequest(
  client: SmsDb,
  input: NotificationRequestInput,
): Promise<RecordedNotificationRequest> {
  const inserted = await client
    .insert(notificationRequests)
    .values({
      event: input.event,
      template: input.template,
      audience: input.audience ?? null,
      channels: serializeChannels(input.channels),
      idempotencyKey: input.idempotencyKey,
      sourceId: input.sourceId ?? null,
    })
    .onConflictDoNothing({ target: notificationRequests.idempotencyKey })
    .returning({ id: notificationRequests.id })

  if (inserted.length > 0) {
    return { id: inserted[0]!.id, created: true }
  }

  const [existing] = await client
    .select({ id: notificationRequests.id })
    .from(notificationRequests)
    .where(eq(notificationRequests.idempotencyKey, input.idempotencyKey))
    .limit(1)
  return { id: existing?.id ?? null, created: false }
}

/** Marks the request done with how many recipients were reached. */
export async function completeNotificationRequest(
  client: SmsDb,
  id: string,
  recipientCount: number,
  status: Extract<NotificationRequestStatus, 'completed' | 'partial'> = 'completed',
): Promise<void> {
  await client
    .update(notificationRequests)
    .set({
      status,
      recipientCount,
      processedAt: new Date().toISOString(),
      errorMessage: null,
    })
    .where(eq(notificationRequests.id, id))
}
