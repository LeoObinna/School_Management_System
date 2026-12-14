/**
 * Phase 4 — service-level wiring for helpdesk notifications.
 *
 * The notification module itself is mocked here; these tests prove the
 * service calls it for each event and, critically, that a no-op triage
 * update (same status, same assignee) does not notify anyone.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { SmsDb } from '../../utils/pagination'

const { spies, dbHolder } = vi.hoisted(() => ({
  spies: {
    created: vi.fn(),
    message: vi.fn(),
    status: vi.fn(),
    assigned: vi.fn(),
  },
  dbHolder: { current: null as unknown },
}))

vi.mock('../helpdesk-notifications', () => ({
  notifyTicketCreated: spies.created,
  notifyTicketMessage: spies.message,
  notifyTicketStatus: spies.status,
  notifyTicketAssigned: spies.assigned,
}))

vi.mock('../../utils/db', () => ({
  get db() {
    return dbHolder.current
  },
}))

import { addMessage, createTicket, updateTicket } from '../helpdesk'
import type { HelpdeskActor } from '../helpdesk'

const MANAGER: HelpdeskActor = {
  userId: 'admin-1',
  isManager: true,
  childIds: [],
}

const PARENT: HelpdeskActor = {
  userId: 'parent-1',
  isManager: false,
  childIds: ['child-1'],
}

function ticket(overrides: Record<string, unknown> = {}) {
  return {
    id: 't-1',
    kind: 'complaint',
    subject: 'Missing report card',
    requesterUserId: 'parent-1',
    requesterStudentId: null,
    departmentId: null,
    assigneeUserId: null,
    priority: 'normal',
    status: 'open',
    resolvedAt: null,
    closedAt: null,
    createdAt: '2026-12-01T00:00:00.000Z',
    updatedAt: '2026-12-01T00:00:00.000Z',
    ...overrides,
  }
}

const USER_ROWS = [{ id: 'parent-1', name: 'Parent', email: 'p@example.com' }]
const COUNT_ROWS = [{ ticketId: 't-1', n: 1 }]
const MESSAGE_ROWS = [
  {
    message: {
      id: 'm-1',
      ticketId: 't-1',
      authorUserId: 'parent-1',
      body: 'Hello',
      isInternal: false,
      createdAt: '2026-12-01T00:00:00.000Z',
    },
    authorName: 'Parent',
  },
]

/** A thenable stand-in for a drizzle query chain. */
function chain(result: unknown) {
  const c: Record<string, unknown> = {
    then: (onFulfilled: unknown, onRejected: unknown) =>
      Promise.resolve(result).then(
        onFulfilled as never,
        onRejected as never,
      ),
  }
  for (const method of [
    'from',
    'where',
    'leftJoin',
    'orderBy',
    'groupBy',
    'limit',
    'set',
    'values',
    'returning',
  ]) {
    c[method] = vi.fn(() => c)
  }
  return c
}

/**
 * Builds a fake db whose select/insert calls resolve the supplied
 * results in order (last result repeats if the code reads more).
 */
function makeDb(selectResults: unknown[], insertResults: unknown[] = []) {
  let selectIndex = 0
  let insertIndex = 0
  const db = {
    select: vi.fn(() =>
      chain(selectResults[Math.min(selectIndex++, selectResults.length - 1)]),
    ),
    insert: vi.fn(() =>
      chain(
        insertResults.length === 0
          ? []
          : insertResults[Math.min(insertIndex++, insertResults.length - 1)],
      ),
    ),
    update: vi.fn(() => chain([])),
  } as unknown as SmsDb
  return db
}

/** Select results for a getTicket call (ticket, users, counts, messages). */
function detailSelects(row: ReturnType<typeof ticket>) {
  return [[row], USER_ROWS, COUNT_ROWS, MESSAGE_ROWS]
}

beforeEach(() => {
  for (const spy of Object.values(spies)) spy.mockReset()
  dbHolder.current = null
})

describe('updateTicket notification wiring', () => {
  it('does not notify when the status is re-saved unchanged', async () => {
    const before = ticket()
    dbHolder.current = makeDb([[before], ...detailSelects(before)])

    await updateTicket('t-1', { status: 'open' }, MANAGER)

    expect(spies.status).not.toHaveBeenCalled()
    expect(spies.assigned).not.toHaveBeenCalled()
  })

  it('notifies the requester when the status really changes', async () => {
    const before = ticket()
    dbHolder.current = makeDb([
      [before],
      ...detailSelects(ticket({ status: 'resolved' })),
    ])

    await updateTicket('t-1', { status: 'resolved' }, MANAGER)

    expect(spies.status).toHaveBeenCalledWith(
      dbHolder.current,
      {
        id: 't-1',
        subject: 'Missing report card',
        requesterUserId: 'parent-1',
      },
      'resolved',
      'admin-1',
    )
  })

  it('notifies a newly assigned staff member only', async () => {
    const before = ticket()
    dbHolder.current = makeDb([
      [before],
      ...detailSelects(ticket({ assigneeUserId: 'admin-2' })),
    ])

    await updateTicket('t-1', { assigneeUserId: 'admin-2' }, MANAGER)

    expect(spies.assigned).toHaveBeenCalledWith(
      dbHolder.current,
      expect.objectContaining({ id: 't-1' }),
      'admin-2',
      'admin-1',
    )
    expect(spies.status).not.toHaveBeenCalled()
  })

  it('does not notify when the same assignee is saved again', async () => {
    const before = ticket({ assigneeUserId: 'admin-2' })
    dbHolder.current = makeDb([[before], ...detailSelects(before)])

    await updateTicket('t-1', { assigneeUserId: 'admin-2' }, MANAGER)

    expect(spies.assigned).not.toHaveBeenCalled()
  })

  it('rejects a non-manager before any notification', async () => {
    dbHolder.current = makeDb([])
    await expect(
      updateTicket('t-1', { status: 'resolved' }, PARENT),
    ).rejects.toThrow('You cannot manage this ticket.')
    expect(spies.status).not.toHaveBeenCalled()
  })
})

describe('createTicket notification wiring', () => {
  it('notifies managers once with the first message body', async () => {
    const created = ticket()
    dbHolder.current = makeDb(detailSelects(created), [[created], []])

    await createTicket(
      { subject: 'Missing report card', body: 'My child has no report.' },
      PARENT,
    )

    expect(spies.created).toHaveBeenCalledTimes(1)
    expect(spies.created).toHaveBeenCalledWith(
      dbHolder.current,
      expect.objectContaining({
        id: 't-1',
        subject: 'Missing report card',
        requesterUserId: 'parent-1',
      }),
      'parent-1',
      'My child has no report.',
    )
  })

  it('rejects a ticket about someone else’s child before notifying', async () => {
    dbHolder.current = makeDb([])
    await expect(
      createTicket(
        {
          subject: 'Fees',
          body: 'Wrong invoice.',
          requesterStudentId: 'other-child',
        },
        PARENT,
      ),
    ).rejects.toThrow('your own children')
    expect(spies.created).not.toHaveBeenCalled()
  })
})

describe('addMessage notification wiring', () => {
  it('passes the new message id and internal flag to the notifier', async () => {
    const before = ticket()
    dbHolder.current = makeDb(
      [[before], ...detailSelects(ticket({ status: 'in_progress' }))],
      [[{ id: 'msg-1' }]],
    )

    await addMessage(
      't-1',
      { body: 'Internal follow-up.', isInternal: true },
      MANAGER,
    )

    expect(spies.message).toHaveBeenCalledWith(
      dbHolder.current,
      expect.objectContaining({ id: 't-1' }),
      'msg-1',
      'admin-1',
      'Internal follow-up.',
      { isManager: true, isInternal: true },
    )
  })

  it('rejects a reply on a closed ticket without notifying', async () => {
    const closed = ticket({ status: 'closed' })
    dbHolder.current = makeDb([[closed]])

    await expect(
      addMessage('t-1', { body: 'One more thing.' }, PARENT),
    ).rejects.toThrow('closed to new messages')
    expect(spies.message).not.toHaveBeenCalled()
  })

  it('marks a requester reply as non-manager traffic', async () => {
    const before = ticket({ status: 'awaiting_requester' })
    dbHolder.current = makeDb(
      [[before], ...detailSelects(ticket({ status: 'in_progress' }))],
      [[{ id: 'msg-2' }]],
    )

    await addMessage('t-1', { body: 'Thank you.' }, PARENT)

    expect(spies.message).toHaveBeenCalledWith(
      dbHolder.current,
      expect.anything(),
      'msg-2',
      'parent-1',
      'Thank you.',
      { isManager: false, isInternal: false },
    )
  })
})
