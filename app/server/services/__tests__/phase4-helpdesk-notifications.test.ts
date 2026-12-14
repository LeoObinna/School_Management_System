/**
 * Phase 4 — helpdesk notification routing and idempotency.
 *
 * Confirms the confirmed behaviour: the other party is notified (never
 * the actor), internal notes are silent, and a redelivered event does
 * not create duplicate notifications.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { SmsDb } from '../../utils/pagination'

const { recordMock, completeMock } = vi.hoisted(() => ({
  recordMock: vi.fn(),
  completeMock: vi.fn(),
}))

vi.mock('../notification-requests', () => ({
  recordNotificationRequest: recordMock,
  completeNotificationRequest: completeMock,
}))

import {
  notifyTicketAssigned,
  notifyTicketCreated,
  notifyTicketMessage,
  notifyTicketStatus,
} from '../helpdesk-notifications'

const TICKET = {
  id: 't-1',
  subject: 'Missing report card',
  requesterUserId: 'parent-1',
}

function makeClient(managerIds: string[]) {
  const inserted: Array<Array<Record<string, unknown>>> = []
  const client = {
    all: vi.fn(async () => managerIds.map((id) => ({ id }))),
    insert: vi.fn(() => ({
      values: vi.fn(async (rows: Array<Record<string, unknown>>) => {
        inserted.push(rows)
      }),
    })),
  } as unknown as SmsDb
  return { client, inserted }
}

beforeEach(() => {
  recordMock.mockReset()
  completeMock.mockReset()
  recordMock.mockResolvedValue({ id: 'req-1', created: true })
  completeMock.mockResolvedValue(undefined)
})

describe('helpdesk notifications', () => {
  it('notifies managers (not the requester) when a ticket is created', async () => {
    const { client, inserted } = makeClient(['admin-1', 'admin-2'])
    await notifyTicketCreated(client, TICKET, 'parent-1', 'My child has no report card.')

    expect(recordMock).toHaveBeenCalledWith(
      client,
      expect.objectContaining({
        idempotencyKey: 'helpdesk.ticket.created:t-1',
        channels: ['in_app'],
        sourceId: 't-1',
      }),
    )
    expect(inserted).toHaveLength(1)
    const rows = inserted[0]!
    expect(rows.map((r) => r.userId)).toEqual(['admin-1', 'admin-2'])
    expect(rows[0]).toMatchObject({
      type: 'helpdesk',
      link: '/manage/helpdesk',
      status: 'unread',
    })
    expect(completeMock).toHaveBeenCalledWith(client, 'req-1', 2)
  })

  it('does not notify the acting manager about their own ticket', async () => {
    const { client, inserted } = makeClient(['admin-1'])
    await notifyTicketCreated(client, TICKET, 'admin-1', 'Logged at reception.')
    // The only manager is the actor → no recipients, no request row.
    expect(inserted).toHaveLength(0)
    expect(recordMock).not.toHaveBeenCalled()
  })

  it('is idempotent: a redelivered event inserts no notifications', async () => {
    recordMock.mockResolvedValue({ id: 'req-1', created: false })
    const { client, inserted } = makeClient(['admin-1'])
    await notifyTicketCreated(client, TICKET, 'parent-1', 'Hello.')
    expect(inserted).toHaveLength(0)
    expect(completeMock).not.toHaveBeenCalled()
  })

  it('notifies managers on a public requester reply', async () => {
    const { client, inserted } = makeClient(['admin-1'])
    await notifyTicketMessage(client, TICKET, 'm-1', 'parent-1', 'Any update?', {
      isManager: false,
      isInternal: false,
    })
    expect(recordMock).toHaveBeenCalledWith(
      client,
      expect.objectContaining({ idempotencyKey: 'helpdesk.message:m-1' }),
    )
    expect(inserted[0]![0]).toMatchObject({
      userId: 'admin-1',
      link: '/manage/helpdesk',
    })
  })

  it('notifies the requester on a public manager reply', async () => {
    const { client, inserted } = makeClient(['admin-1'])
    await notifyTicketMessage(client, TICKET, 'm-2', 'admin-1', 'It is ready.', {
      isManager: true,
      isInternal: false,
    })
    expect(inserted[0]![0]).toMatchObject({
      userId: 'parent-1',
      link: '/portal/helpdesk',
    })
  })

  it('never notifies anyone about an internal note', async () => {
    const { client, inserted } = makeClient(['admin-1'])
    await notifyTicketMessage(client, TICKET, 'm-3', 'admin-1', 'Check payment ledger.', {
      isManager: true,
      isInternal: true,
    })
    expect(inserted).toHaveLength(0)
    expect(recordMock).not.toHaveBeenCalled()
  })

  it('notifies the requester on a status change with a per-status key', async () => {
    const { client, inserted } = makeClient([])
    await notifyTicketStatus(client, TICKET, 'resolved', 'admin-1')
    expect(recordMock).toHaveBeenCalledWith(
      client,
      expect.objectContaining({
        idempotencyKey: 'helpdesk.ticket.status:t-1:resolved',
      }),
    )
    expect(inserted[0]![0]).toMatchObject({ userId: 'parent-1' })
    expect(String(inserted[0]![0]!.body)).toContain('resolved')
  })

  it('does not notify the requester about their own status change', async () => {
    const { client, inserted } = makeClient([])
    await notifyTicketStatus(client, TICKET, 'closed', 'parent-1')
    expect(inserted).toHaveLength(0)
  })

  it('notifies a new assignee but not on self-assignment', async () => {
    const { client, inserted } = makeClient([])
    await notifyTicketAssigned(client, TICKET, 'admin-2', 'admin-1')
    expect(inserted[0]![0]).toMatchObject({
      userId: 'admin-2',
      link: '/manage/helpdesk',
    })

    const self = makeClient([])
    await notifyTicketAssigned(self.client, TICKET, 'admin-1', 'admin-1')
    expect(self.inserted).toHaveLength(0)
  })
})

describe('recipient resolution edge cases', () => {
  it('does nothing when there are no managers to notify', async () => {
    const { client, inserted } = makeClient([])
    await notifyTicketCreated(client, TICKET, 'parent-1', 'Hello.')
    expect(inserted).toHaveLength(0)
    expect(recordMock).not.toHaveBeenCalled()
    expect(completeMock).not.toHaveBeenCalled()
  })

  it('sends one notification per person even with duplicate role grants', async () => {
    const { client, inserted } = makeClient(['admin-1', 'admin-1', 'admin-2'])
    await notifyTicketCreated(client, TICKET, 'parent-1', 'Hello.')
    expect(inserted[0]!.map((r) => r.userId)).toEqual(['admin-1', 'admin-2'])
    expect(completeMock).toHaveBeenCalledWith(client, 'req-1', 2)
  })

  it('ignores empty user ids returned by the manager query', async () => {
    const { client, inserted } = makeClient(['', 'admin-1'])
    await notifyTicketCreated(client, TICKET, 'parent-1', 'Hello.')
    expect(inserted[0]!.map((r) => r.userId)).toEqual(['admin-1'])
  })

  it('a manager replying to their own ticket notifies nobody', async () => {
    // The requester is also the manager on the ticket (staff self-help).
    const ownTicket = { ...TICKET, requesterUserId: 'admin-1' }
    const { client, inserted } = makeClient(['admin-1', 'admin-2'])
    await notifyTicketMessage(client, ownTicket, 'm-9', 'admin-1', 'Noted.', {
      isManager: true,
      isInternal: false,
    })
    expect(inserted).toHaveLength(0)
    expect(recordMock).not.toHaveBeenCalled()
  })

  it('a requester reply with no managers on duty stays silent', async () => {
    const { client, inserted } = makeClient([])
    await notifyTicketMessage(client, TICKET, 'm-10', 'parent-1', 'Hello?', {
      isManager: false,
      isInternal: false,
    })
    expect(inserted).toHaveLength(0)
  })
})

describe('message content', () => {
  it('truncates a long first message to a 200-character preview', async () => {
    const { client, inserted } = makeClient(['admin-1'])
    await notifyTicketCreated(client, TICKET, 'parent-1', 'x'.repeat(400))
    const body = String(inserted[0]![0]!.body)
    expect(body).toHaveLength(200)
    expect(body.endsWith('…')).toBe(true)
    expect(body).toBe(`${'x'.repeat(199)}…`)
  })

  it('keeps a short message body unchanged and trimmed', async () => {
    const { client, inserted } = makeClient(['admin-1'])
    await notifyTicketMessage(client, TICKET, 'm-11', 'parent-1', '  Any update?  ', {
      isManager: false,
      isInternal: false,
    })
    expect(inserted[0]![0]!.body).toBe('Any update?')
  })

  it('includes the ticket subject in the notification title', async () => {
    const { client, inserted } = makeClient(['admin-1'])
    await notifyTicketCreated(client, TICKET, 'parent-1', 'Hello.')
    expect(inserted[0]![0]!.title).toBe(
      'New helpdesk ticket: Missing report card',
    )
    expect(inserted[0]![0]!.audience).toBe('all')
    expect(typeof inserted[0]![0]!.createdAt).toBe('string')
  })

  it('renders an underscored status as readable words', async () => {
    const { client, inserted } = makeClient([])
    await notifyTicketStatus(client, TICKET, 'awaiting_requester', 'admin-1')
    expect(String(inserted[0]![0]!.body)).toContain('awaiting requester')
    expect(String(inserted[0]![0]!.body)).not.toContain('_')
  })

  it('keys an assignment by ticket and assignee', async () => {
    const { client } = makeClient([])
    await notifyTicketAssigned(client, TICKET, 'admin-2', 'admin-1')
    expect(recordMock).toHaveBeenCalledWith(
      client,
      expect.objectContaining({
        idempotencyKey: 'helpdesk.ticket.assignee:t-1:admin-2',
        sourceId: 't-1',
      }),
    )
  })
})

describe('idempotency across every event type', () => {
  beforeEach(() => {
    recordMock.mockResolvedValue({ id: 'req-1', created: false })
  })

  it('does not re-notify a redelivered reply', async () => {
    const { client, inserted } = makeClient(['admin-1'])
    await notifyTicketMessage(client, TICKET, 'm-1', 'parent-1', 'Hello?', {
      isManager: false,
      isInternal: false,
    })
    expect(inserted).toHaveLength(0)
  })

  it('does not re-notify a redelivered status change', async () => {
    const { client, inserted } = makeClient([])
    await notifyTicketStatus(client, TICKET, 'resolved', 'admin-1')
    expect(inserted).toHaveLength(0)
    expect(completeMock).not.toHaveBeenCalled()
  })

  it('does not re-notify a redelivered assignment', async () => {
    const { client, inserted } = makeClient([])
    await notifyTicketAssigned(client, TICKET, 'admin-2', 'admin-1')
    expect(inserted).toHaveLength(0)
    expect(completeMock).not.toHaveBeenCalled()
  })

  it('still delivers when the request row has no id, but skips completion', async () => {
    recordMock.mockResolvedValue({ id: null, created: true })
    const { client, inserted } = makeClient(['admin-1'])
    await notifyTicketCreated(client, TICKET, 'parent-1', 'Hello.')
    expect(inserted).toHaveLength(1)
    expect(completeMock).not.toHaveBeenCalled()
  })
})
