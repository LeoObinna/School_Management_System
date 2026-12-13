/**
 * Push subscription registry (Phase 4, spec §5.8).
 *
 * A browser registers its push endpoint and keys once per device; the
 * portal can list (metadata only), re-register or revoke. Endpoints and
 * keys are never serialized back to the client or written to audit logs.
 */
import { and, eq, isNull } from 'drizzle-orm'
import { pushSubscriptions } from '../../database/schema'
import type { PushSubscription } from '../../shared/types'
import type { PushSubscriptionCreate } from '../../shared/schemas/notifications'
import { smsNotFound } from '../utils/http-errors'
import type { SmsDb } from '../utils/pagination'

async function db(): Promise<SmsDb> {
  return (await import('../utils/db')).db
}

function toPublic(row: typeof pushSubscriptions.$inferSelect): PushSubscription {
  return {
    id: row.id,
    userId: row.userId,
    userAgent: row.userAgent,
    expiresAt: row.expiresAt,
    revokedAt: row.revokedAt,
    createdAt: row.createdAt,
  }
}

/** Active (non-revoked) subscriptions for the caller, metadata only. */
export async function listPushSubscriptions(
  userId: string,
): Promise<{ data: PushSubscription[] }> {
  const client = await db()
  const rows = await client
    .select()
    .from(pushSubscriptions)
    .where(
      and(
        eq(pushSubscriptions.userId, userId),
        isNull(pushSubscriptions.revokedAt),
      ),
    )
  return { data: rows.map(toPublic) }
}

/**
 * Registers (or re-activates) one device endpoint. The endpoint is the
 * natural key: re-registering after a permission prompt updates the
 * keys instead of creating duplicates.
 */
export async function registerPushSubscription(
  userId: string,
  input: PushSubscriptionCreate,
): Promise<PushSubscription> {
  const client = await db()
  const now = new Date().toISOString()

  const [existing] = await client
    .select({ id: pushSubscriptions.id })
    .from(pushSubscriptions)
    .where(eq(pushSubscriptions.endpoint, input.endpoint))
    .limit(1)

  if (existing) {
    const [updated] = await client
      .update(pushSubscriptions)
      .set({
        userId,
        p256dh: input.keys.p256dh,
        auth: input.keys.auth,
        userAgent: input.userAgent ?? null,
        expiresAt: input.expiresAt ?? null,
        revokedAt: null,
      })
      .where(eq(pushSubscriptions.id, existing.id))
      .returning()
    return toPublic(updated!)
  }

  const [row] = await client
    .insert(pushSubscriptions)
    .values({
      userId,
      endpoint: input.endpoint,
      p256dh: input.keys.p256dh,
      auth: input.keys.auth,
      userAgent: input.userAgent ?? null,
      expiresAt: input.expiresAt ?? null,
      createdAt: now,
    })
    .returning()
  return toPublic(row!)
}

/** Revokes one of the caller's subscriptions (idempotent). */
export async function revokePushSubscription(
  userId: string,
  id: string,
): Promise<PushSubscription> {
  const client = await db()
  const [row] = await client
    .select()
    .from(pushSubscriptions)
    .where(
      and(eq(pushSubscriptions.id, id), eq(pushSubscriptions.userId, userId)),
    )
    .limit(1)
  if (!row) throw smsNotFound('Push subscription not found.')
  if (row.revokedAt) return toPublic(row)

  const [updated] = await client
    .update(pushSubscriptions)
    .set({ revokedAt: new Date().toISOString() })
    .where(eq(pushSubscriptions.id, id))
    .returning()
  return toPublic(updated!)
}
