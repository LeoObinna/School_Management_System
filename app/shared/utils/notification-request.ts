/**
 * Notification request/channel contract (spec §6/§5.8, Phase 4).
 *
 * Every source event records one `notification_requests` row keyed by a
 * deterministic idempotency key (`event:sourceId`), so an at-least-once
 * queue redelivery returns the existing request instead of creating a
 * second fan-out. Per-recipient channel rows use
 * {@link deliveryIdempotencyKey} for the same reason.
 */
import type { NotificationChannel } from '../types'

export const NOTIFICATION_CHANNELS: readonly NotificationChannel[] = [
  'in_app',
  'email',
  'sms',
  'push',
]

/** `event:sourceId` — deterministic per source record. */
export function buildNotificationIdempotencyKey(
  event: string,
  sourceId: string,
): string {
  return `${event}:${sourceId}`
}

/** One channel-delivery key: request + channel + recipient. */
export function deliveryIdempotencyKey(
  requestKey: string,
  channel: NotificationChannel,
  recipient: string,
): string {
  return `${requestKey}:${channel}:${recipient}`
}

/** JSON-encodes the requested channel list for storage. */
export function serializeChannels(
  channels: readonly NotificationChannel[],
): string {
  return JSON.stringify([...new Set(channels)])
}

/**
 * Parses a stored channel list. Unknown values are dropped rather than
 * failing the read path, so a future channel cannot break old rows.
 */
export function parseChannels(raw: string | null | undefined): NotificationChannel[] {
  if (!raw) return []
  let parsed: unknown
  try {
    parsed = JSON.parse(raw)
  } catch {
    return []
  }
  if (!Array.isArray(parsed)) return []
  return parsed.filter((value): value is NotificationChannel =>
    NOTIFICATION_CHANNELS.includes(value as NotificationChannel),
  )
}
