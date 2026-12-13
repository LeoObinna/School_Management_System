/**
 * Phase 4 gate — channel and idempotency contract.
 *
 * A source event records one request keyed by `event:sourceId`, channel
 * deliveries are keyed per request/channel/recipient, and an
 * unconfigured push provider records a failed delivery without ever
 * storing the browser endpoint.
 */
import { describe, expect, it, vi } from 'vitest'
import {
  buildNotificationIdempotencyKey,
  deliveryIdempotencyKey,
  parseChannels,
  serializeChannels,
} from '../../../shared/utils/notification-request'
import {
  dispatchPushSend,
  recipientFilterSql,
} from '../notification-dispatch'
import { recordNotificationRequest } from '../notification-requests'
import type { SmsDb } from '../../utils/pagination'
import type { AnnouncementTarget } from '../../../shared/types'

// Renders a drizzle sql`...` object to { text, params } without a DB.
function renderSql(sqlObj: { queryChunks: unknown[] }): {
  text: string
  params: unknown[]
} {
  const params: unknown[] = []
  const walk = (chunks: unknown[]): string =>
    chunks
      .map((chunk) => {
        // StringChunk: an array-like wrapper whose string elements are
        // raw SQL TEXT (never bind parameters).
        if (Array.isArray(chunk)) {
          return (chunk as unknown[]).map((c) => String(c)).join('')
        }
        if (chunk && typeof chunk === 'object') {
          const c = chunk as Record<string, unknown>
          if (Array.isArray(c.value)) {
            return (c.value as unknown[]).map((v) => String(v)).join('')
          }
          // Nested sql`...` fragment.
          if ('queryChunks' in c) {
            return walk(c.queryChunks as unknown[])
          }
        }
        // A bare primitive in a queryChunks slot is a bind parameter.
        params.push(chunk)
        return '?'
      })
      .join('')
  return { text: walk(sqlObj.queryChunks), params }
}

describe('notification idempotency keys', () => {
  it('is deterministic per event and source record', () => {
    expect(
      buildNotificationIdempotencyKey('announcement.published', 'ann-1'),
    ).toBe('announcement.published:ann-1')
    expect(
      buildNotificationIdempotencyKey('announcement.published', 'ann-2'),
    ).not.toBe(
      buildNotificationIdempotencyKey('announcement.published', 'ann-1'),
    )
  })

  it('keys deliveries per request, channel and recipient', () => {
    const request = buildNotificationIdempotencyKey('result.published', 'pub-1')
    const a = deliveryIdempotencyKey(request, 'email', 'parent-1')
    const b = deliveryIdempotencyKey(request, 'push', 'parent-1')
    const c = deliveryIdempotencyKey(request, 'email', 'parent-2')
    expect(new Set([a, b, c]).size).toBe(3)
    // A redelivery produces the identical key.
    expect(deliveryIdempotencyKey(request, 'email', 'parent-1')).toBe(a)
  })

  it('round-trips channel lists and drops unknown values', () => {
    const raw = serializeChannels(['in_app', 'email', 'email'])
    expect(parseChannels(raw)).toEqual(['in_app', 'email'])
    expect(parseChannels('["in_app","carrier_pigeon"]')).toEqual(['in_app'])
    expect(parseChannels('not json')).toEqual([])
    expect(parseChannels(null)).toEqual([])
  })
})

describe('announcement target recipient filter', () => {
  it('falls back to the role audience when there are no targets', () => {
    const { text, params } = renderSql(recipientFilterSql('parents', []))
    expect(text).toContain('user_roles')
    expect(params).toEqual(['parent'])
  })

  it('public-only targets reach no authenticated inbox', () => {
    const targets: AnnouncementTarget[] = [
      {
        id: 't1',
        announcementId: 'a1',
        targetType: 'public',
        targetId: null,
        createdAt: '',
      },
    ]
    const { text } = renderSql(recipientFilterSql('all', targets))
    expect(text).toContain('1 = 0')
  })

  it('a class target reaches students and their guardians', () => {
    const targets: AnnouncementTarget[] = [
      {
        id: 't1',
        announcementId: 'a1',
        targetType: 'class',
        targetId: 'class-1',
        createdAt: '',
      },
    ]
    const { text, params } = renderSql(recipientFilterSql('parents', targets))
    expect(text).toContain('student_enrollments')
    expect(text).toContain('student_parents')
    // The class id is bound, not interpolated, and the role audience is
    // not applied once explicit targets exist.
    expect(params).toContain('class-1')
    expect(params).not.toContain('parent')
  })

  it('explicit targets replace the role audience (confirmed semantics)', () => {
    // Confirmed: targets are not unioned with the role audience. Even
    // with audience 'parents', only the named class/user are targeted,
    // so no role slug may appear as a bound parameter.
    const targets: AnnouncementTarget[] = [
      {
        id: 't1',
        announcementId: 'a1',
        targetType: 'class',
        targetId: 'class-1',
        createdAt: '',
      },
      {
        id: 't2',
        announcementId: 'a1',
        targetType: 'user',
        targetId: 'user-9',
        createdAt: '',
      },
    ]
    const { text, params } = renderSql(recipientFilterSql('parents', targets))
    // Class targeting binds the class id twice: once for the students
    // in the class and once for their guardians.
    expect(params).toEqual(['class-1', 'class-1', 'user-9'])
    expect(text).toContain(' UNION ')
    expect(params).not.toContain('parent')
  })

  it('a user target binds that account id', () => {    const targets: AnnouncementTarget[] = [
      {
        id: 't1',
        announcementId: 'a1',
        targetType: 'user',
        targetId: 'user-9',
        createdAt: '',
      },
    ]
    const { params } = renderSql(recipientFilterSql('all', targets))
    expect(params).toContain('user-9')
  })
})

describe('notification request idempotency', () => {
  function client(insertedRows: { id: string }[], existingRows: { id: string }[]) {
    const inserted: Record<string, unknown>[] = []
    const chain = {
      values: vi.fn((values: Record<string, unknown>) => {
        inserted.push(values)
        return chain
      }),
      onConflictDoNothing: vi.fn(() => chain),
      returning: vi.fn(async () => insertedRows),
    }
    const selectChain = {
      from: vi.fn().mockReturnThis(),
      where: vi.fn().mockReturnThis(),
      limit: vi.fn(async () => existingRows),
    }
    const db = {
      insert: vi.fn(() => chain),
      select: vi.fn(() => selectChain),
    } as unknown as SmsDb
    return { db, inserted }
  }

  it('reports created=true when the key is new', async () => {
    const fake = client([{ id: 'req-1' }], [])
    const result = await recordNotificationRequest(fake.db, {
      event: 'announcement.published',
      template: 'announcement',
      audience: 'parents',
      channels: ['in_app', 'email'],
      idempotencyKey: 'announcement.published:ann-1',
      sourceId: 'ann-1',
    })
    expect(result).toEqual({ id: 'req-1', created: true })
    expect(fake.inserted[0]).toMatchObject({
      event: 'announcement.published',
      channels: '["in_app","email"]',
      idempotencyKey: 'announcement.published:ann-1',
    })
  })

  it('returns the existing request on redelivery', async () => {
    const fake = client([], [{ id: 'req-existing' }])
    const result = await recordNotificationRequest(fake.db, {
      event: 'announcement.published',
      template: 'announcement',
      channels: ['in_app'],
      idempotencyKey: 'announcement.published:ann-1',
    })
    expect(result).toEqual({ id: 'req-existing', created: false })
  })
})

describe('push channel', () => {
  function pushClient(subscription: Record<string, unknown> | null) {
    const inserted: Record<string, unknown>[] = []
    const selectChain = {
      from: vi.fn().mockReturnThis(),
      where: vi.fn().mockReturnThis(),
      limit: vi.fn(async () => (subscription ? [subscription] : [])),
    }
    const insertChain = {
      values: vi.fn(async (values: Record<string, unknown>) => {
        inserted.push(values)
      }),
    }
    const updateChain = {
      set: vi.fn().mockReturnThis(),
      where: vi.fn(async () => undefined),
    }
    const db = {
      select: vi.fn(() => selectChain),
      insert: vi.fn(() => insertChain),
      update: vi.fn(() => updateChain),
    } as unknown as SmsDb
    return { db, inserted }
  }

  it('records a failed push delivery when VAPID is not configured', async () => {
    const fake = pushClient({
      endpoint: 'https://push.example/abc',
      p256dh: 'key',
      auth: 'secret',
      revokedAt: null,
    })

    const delivered = await dispatchPushSend(
      fake.db,
      {
        kind: 'push.send',
        subscriptionId: '11111111-1111-4111-8111-111111111111',
        title: 'Fees due',
        body: 'Term invoice is ready.',
        idempotencyKey: 'fees.due:inv-1:push:11111111-1111-4111-8111-111111111111',
      },
      {},
    )

    expect(delivered).toBe(0)
    expect(fake.inserted[0]).toMatchObject({
      channel: 'push',
      provider: 'push',
      status: 'failed',
      errorMessage: 'Push provider is not configured.',
    })
    // The endpoint is never written to the delivery log.
    expect(JSON.stringify(fake.inserted[0])).not.toContain('push.example')
    expect(fake.inserted[0]!.recipientAddress).toBe(
      'push:11111111-1111-4111-8111-111111111111',
    )
  })

  it('acknowledges a revoked subscription without dispatching', async () => {
    const fake = pushClient({
      endpoint: 'https://push.example/abc',
      p256dh: 'key',
      auth: 'secret',
      revokedAt: '2026-12-01T00:00:00.000Z',
    })
    const delivered = await dispatchPushSend(
      fake.db,
      {
        kind: 'push.send',
        subscriptionId: '11111111-1111-4111-8111-111111111111',
        title: 'Fees due',
        body: 'Term invoice is ready.',
      },
      {},
    )
    expect(delivered).toBe(0)
    expect(fake.inserted).toHaveLength(0)
  })
})
