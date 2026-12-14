/**
 * Helpdesk event notifications (Phase 4, spec §6/§5.8).
 *
 * Every helpdesk event records one idempotent `notification_requests`
 * row before fan-out, so a redelivery of the same action cannot create
 * duplicate in-app notifications (the fan-out only runs when the
 * request row was newly created).
 *
 * Routing:
 * - ticket created          → every `helpdesk.manage` holder
 * - public requester reply  → every `helpdesk.manage` holder
 * - public manager reply    → the requester
 * - status change           → the requester
 * - assignment              → the assignee
 * - internal note           → nobody (staff-only by definition)
 *
 * The acting user is always excluded from their own notifications.
 */
import { sql } from 'drizzle-orm'
import { notifications } from '../../database/schema'
import type { SmsDb } from '../utils/pagination'
import {
  completeNotificationRequest,
  recordNotificationRequest,
} from './notification-requests'

const MANAGER_LINK = '/manage/helpdesk'
const REQUESTER_LINK = '/portal/helpdesk'

function preview(text: string, max = 200): string {
  const trimmed = text.trim()
  return trimmed.length > max ? `${trimmed.slice(0, max - 1)}…` : trimmed
}

interface Recipient {
  userId: string
  link: string
}

interface FanOutInput {
  /** Deterministic idempotency key, e.g. `helpdesk.message:<messageId>`. */
  key: string
  ticketId: string
  title: string
  body: string
  recipients: Recipient[]
}

/**
 * Records the request, then inserts one in-app notification per
 * recipient. A repeat call with the same key is a no-op.
 */
async function fanOut(client: SmsDb, input: FanOutInput): Promise<void> {
  if (input.recipients.length === 0) return

  const request = await recordNotificationRequest(client, {
    event: input.key.split(':')[0] ?? 'helpdesk',
    template: 'helpdesk',
    channels: ['in_app'],
    idempotencyKey: input.key,
    sourceId: input.ticketId,
  })
  if (!request.created) return

  const now = new Date().toISOString()
  await client.insert(notifications).values(
    input.recipients.map((recipient) => ({
      userId: recipient.userId,
      type: 'helpdesk',
      title: input.title,
      body: input.body,
      link: recipient.link,
      audience: 'all' as const,
      status: 'unread' as const,
      createdAt: now,
    })),
  )

  if (request.id) {
    await completeNotificationRequest(
      client,
      request.id,
      input.recipients.length,
    )
  }
}

/** Active users holding `helpdesk.manage`, minus the acting user. */
async function managerRecipients(
  client: SmsDb,
  excludeUserId: string,
): Promise<Recipient[]> {
  const rows = await client.all<{ id: string }>(sql`
    SELECT DISTINCT ur.user_id AS id
    FROM user_roles ur
    JOIN role_permissions rp ON rp.role_id = ur.role_id
    JOIN permissions p ON p.id = rp.permission_id
    JOIN users u ON u.id = ur.user_id
    WHERE p.slug = 'helpdesk.manage'
      AND u.is_active = true AND u.deleted_at IS NULL
  `)
  // DISTINCT already dedupes in SQL; the extra Set guard keeps a duplicate
  // role grant from ever producing two notifications for one person.
  const ids = [
    ...new Set(
      rows
        .map((row) => row.id)
        .filter((id) => Boolean(id) && id !== excludeUserId),
    ),
  ]
  return ids.map((userId) => ({ userId, link: MANAGER_LINK }))
}

export interface HelpdeskTicketRef {
  id: string
  subject: string
  requesterUserId: string
}

/** A new ticket was opened: alert the helpdesk managers. */
export async function notifyTicketCreated(
  client: SmsDb,
  ticket: HelpdeskTicketRef,
  actorUserId: string,
  firstMessage: string,
): Promise<void> {
  await fanOut(client, {
    key: `helpdesk.ticket.created:${ticket.id}`,
    ticketId: ticket.id,
    title: `New helpdesk ticket: ${ticket.subject}`,
    body: preview(firstMessage),
    recipients: await managerRecipients(client, actorUserId),
  })
}

/**
 * A message was added. Internal notes never notify anyone; a public
 * reply notifies the other side of the conversation.
 */
export async function notifyTicketMessage(
  client: SmsDb,
  ticket: HelpdeskTicketRef,
  messageId: string,
  actorUserId: string,
  body: string,
  options: { isManager: boolean; isInternal: boolean },
): Promise<void> {
  if (options.isInternal) return

  const recipients = options.isManager
    ? ticket.requesterUserId === actorUserId
      ? []
      : [{ userId: ticket.requesterUserId, link: REQUESTER_LINK }]
    : await managerRecipients(client, actorUserId)

  await fanOut(client, {
    key: `helpdesk.message:${messageId}`,
    ticketId: ticket.id,
    title: `New reply on: ${ticket.subject}`,
    body: preview(body),
    recipients,
  })
}

/** Status changed (open → in_progress → resolved…): tell the requester. */
export async function notifyTicketStatus(
  client: SmsDb,
  ticket: HelpdeskTicketRef,
  status: string,
  actorUserId: string,
): Promise<void> {
  if (ticket.requesterUserId === actorUserId) return
  await fanOut(client, {
    key: `helpdesk.ticket.status:${ticket.id}:${status}`,
    ticketId: ticket.id,
    title: `Ticket updated: ${ticket.subject}`,
    body: `Your ticket is now "${status.replace(/_/g, ' ')}".`,
    recipients: [{ userId: ticket.requesterUserId, link: REQUESTER_LINK }],
  })
}

/** Ticket assigned: tell the staff member who now owns it. */
export async function notifyTicketAssigned(
  client: SmsDb,
  ticket: HelpdeskTicketRef,
  assigneeUserId: string,
  actorUserId: string,
): Promise<void> {
  if (assigneeUserId === actorUserId) return
  await fanOut(client, {
    key: `helpdesk.ticket.assignee:${ticket.id}:${assigneeUserId}`,
    ticketId: ticket.id,
    title: `Ticket assigned to you: ${ticket.subject}`,
    body: 'A helpdesk ticket has been assigned to you.',
    recipients: [{ userId: assigneeUserId, link: MANAGER_LINK }],
  })
}
