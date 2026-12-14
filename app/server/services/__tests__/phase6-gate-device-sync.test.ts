/**
 * Phase 6 gate — offline sync application.
 *
 * Proves the device service writes only accepted movements into the
 * authoritative gate logs, records student-release conflicts without
 * releasing the child, and treats a replayed batch idempotently.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'

interface InsertItem {
  __table: unknown
  __values: Record<string, unknown>
}

let tableResults = new Map<unknown, unknown[]>()
let batches: InsertItem[] = []

function makeSelectChain() {
  let table: unknown = null
  const chain: Record<string, unknown> = {
    from: (value: unknown) => {
      table = value
      return chain
    },
    where: () => chain,
    limit: () => chain,
    orderBy: () => chain,
    offset: () => chain,
    leftJoin: () => chain,
    innerJoin: () => chain,
  }
  const promise = () => Promise.resolve(tableResults.get(table) ?? [])
  chain.then = (onFulfilled: unknown, onRejected: unknown) =>
    promise().then(
      onFulfilled as (value: unknown[]) => unknown,
      onRejected as (reason: unknown) => unknown,
    )
  chain.catch = (onRejected: unknown) =>
    promise().catch(onRejected as (reason: unknown) => unknown)
  chain.finally = (onFinally: unknown) =>
    promise().finally(onFinally as () => void)
  return chain
}

vi.mock('../../utils/db', () => ({
  db: {
    select: () => makeSelectChain(),
    insert: (table: unknown) => ({
      values: (values: Record<string, unknown>) => ({ __table: table, __values: values }),
    }),
    batch: async (items: InsertItem[]) => {
      batches.push(...items)
      return []
    },
  },
}))

import {
  gateSyncEvents,
  staffProfiles,
  staffGateLogs,
  studentGateLogs,
  students,
  teachers,
} from '../../../database/schema'
import {
  generateGateDeviceToken,
  hashGateDeviceToken,
  syncGateDeviceEvents,
} from '../gate-devices'

const RECENT = new Date(Date.now() - 60_000).toISOString()
const FUTURE = new Date(Date.now() + 3_600_000).toISOString()

beforeEach(() => {
  tableResults = new Map()
  batches = []
  tableResults.set(gateSyncEvents, [{ clientEventId: 'dup-1' }])
  tableResults.set(students, [{ id: 'student-1' }])
  tableResults.set(teachers, [{ id: 'teacher-1' }])
  tableResults.set(staffProfiles, [])
})

describe('device token helpers', () => {
  it('generates opaque, unique tokens and stores only a hash', async () => {
    const first = generateGateDeviceToken()
    const second = generateGateDeviceToken()
    expect(first.startsWith('gdk_')).toBe(true)
    expect(first).not.toBe(second)

    const hash = await hashGateDeviceToken(first)
    expect(hash).not.toBe(first)
    expect(hash).toHaveLength(64)
    expect(await hashGateDeviceToken(first)).toBe(hash)
  })
})

describe('offline sync application', () => {
  it('accepts staff movements, records conflicts and skips duplicates', async () => {
    const result = await syncGateDeviceEvents('device-1', {
      events: [
        {
          clientEventId: 'dup-1',
          eventType: 'student_gate',
          direction: 'in',
          occurredAt: RECENT,
          studentId: 'student-1',
        },
        {
          clientEventId: 'staff-in-1',
          eventType: 'staff_gate',
          direction: 'in',
          occurredAt: RECENT,
          personType: 'teacher',
          teacherId: 'teacher-1',
        },
        {
          clientEventId: 'release-1',
          eventType: 'student_gate',
          direction: 'out',
          occurredAt: RECENT,
          studentId: 'student-1',
        },
        {
          clientEventId: 'future-1',
          eventType: 'staff_gate',
          direction: 'in',
          occurredAt: FUTURE,
          personType: 'teacher',
          teacherId: 'teacher-1',
        },
      ],
    })

    expect(result).toMatchObject({
      deviceId: 'device-1',
      received: 4,
      accepted: 1,
      conflicts: 1,
      rejected: 1,
      duplicates: 1,
    })
    expect(result.events).toContainEqual({
      clientEventId: 'release-1',
      status: 'conflict',
      reason:
        'Student release must be verified online against the pick-up authorization.',
    })

    // Accepted staff movement + three ledger rows; a conflict never
    // writes into student_gate_logs.
    expect(batches).toHaveLength(4)
    expect(batches.some((item) => item.__table === studentGateLogs)).toBe(false)

    const staffLog = batches.find((item) => item.__table === staffGateLogs)
    expect(staffLog?.__values).toMatchObject({
      personType: 'teacher',
      teacherId: 'teacher-1',
      direction: 'in',
      recordedById: null,
    })

    const conflictRow = batches.find(
      (item) =>
        item.__table === gateSyncEvents &&
        item.__values.clientEventId === 'release-1',
    )
    expect(conflictRow?.__values.status).toBe('conflict')
    expect(String(conflictRow?.__values.reason)).toMatch(/verified online/)
  })

  it('replaying a processed batch is idempotent', async () => {
    const result = await syncGateDeviceEvents('device-1', {
      events: [
        {
          clientEventId: 'dup-1',
          eventType: 'student_gate',
          direction: 'in',
          occurredAt: RECENT,
          studentId: 'student-1',
        },
      ],
    })
    expect(result.duplicates).toBe(1)
    expect(result.accepted).toBe(0)
    expect(batches).toHaveLength(0)
  })
})
