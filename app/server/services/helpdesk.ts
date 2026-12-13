/**
 * Helpdesk / complaints (Phase 4, spec §5.8).
 *
 * A ticket belongs to its requester (parent, student or staff member).
 * `helpdesk.view` holders read their own tickets; `helpdesk.manage`
 * holders read every ticket, triage it and may add internal notes.
 * Internal notes are filtered out for the requester on every read path.
 */
import { and, asc, desc, eq, inArray, sql, type SQL } from 'drizzle-orm'
import {
  helpdeskMessages,
  helpdeskTickets,
  users,
} from '../../database/schema'
import type {
  HelpdeskMessage,
  HelpdeskTicket,
  HelpdeskTicketDetail,
  HelpdeskTicketListItem,
  Paginated,
} from '../../shared/types'
import type {
  HelpdeskMessageCreate,
  HelpdeskTicketCreate,
  HelpdeskTicketListQuery,
  HelpdeskTicketUpdate,
} from '../../shared/schemas/helpdesk'
import { smsForbidden, smsNotFound } from '../utils/http-errors'
import type { SmsDb } from '../utils/pagination'
import { toJsonModel } from '../utils/serialize'
import type { H3Event } from 'h3'
import { resolveActorBusinessIds } from '../utils/auth/actor'
import type { AuthContext } from '../utils/auth/context'
import {
  notifyTicketAssigned,
  notifyTicketCreated,
  notifyTicketMessage,
  notifyTicketStatus,
} from './helpdesk-notifications'

async function db(): Promise<SmsDb> {
  return (await import('../utils/db')).db
}

export interface HelpdeskActor {
  userId: string
  /** True for `helpdesk.manage` holders: full triage and internal notes. */
  isManager: boolean
  /** Children linked to the caller (lets a parent raise a child ticket). */
  childIds: string[]
}

/**
 * Builds the service actor from the request. The manager flag comes from
 * the server-loaded permission set, never from the client.
 */
export async function resolveHelpdeskActor(
  event: H3Event,
  auth: AuthContext,
): Promise<HelpdeskActor> {
  const ids = await resolveActorBusinessIds(event)
  return {
    userId: auth.user.id,
    isManager:
      auth.permissions.includes('helpdesk.manage') ||
      auth.roles.includes('super_admin'),
    childIds: ids.children,
  }
}

function all(conditions: Array<SQL | undefined>): SQL {
  return and(...conditions) ?? sql`true`
}

type TicketRow = typeof helpdeskTickets.$inferSelect

async function ticketOrThrow(
  client: SmsDb,
  id: string,
): Promise<TicketRow> {
  const [row] = await client
    .select()
    .from(helpdeskTickets)
    .where(eq(helpdeskTickets.id, id))
    .limit(1)
  if (!row) throw smsNotFound('Ticket not found.')
  return row
}

/** Throws unless the caller may read the ticket. */
function assertCanRead(ticket: TicketRow, actor: HelpdeskActor): void {
  if (actor.isManager) return
  if (ticket.requesterUserId !== actor.userId) {
    throw smsNotFound('Ticket not found.')
  }
}

function assertCanManage(actor: HelpdeskActor): void {
  if (!actor.isManager) {
    throw smsForbidden('You cannot manage this ticket.')
  }
}

/** Maps ticket rows + display names onto the list item shape. */
async function decorate(
  client: SmsDb,
  rows: TicketRow[],
): Promise<HelpdeskTicketListItem[]> {
  if (rows.length === 0) return []

  const userIds = [
    ...new Set(
      rows.flatMap((row) =>
        [row.requesterUserId, row.assigneeUserId].filter(
          (id): id is string => Boolean(id),
        ),
      ),
    ),
  ]
  const nameById = new Map<string, { name: string; email: string }>()
  if (userIds.length > 0) {
    const userRows = await client
      .select({ id: users.id, name: users.name, email: users.email })
      .from(users)
      .where(inArray(users.id, userIds))
    for (const row of userRows) {
      nameById.set(row.id, { name: row.name, email: row.email })
    }
  }

  const counts = await client
    .select({
      ticketId: helpdeskMessages.ticketId,
      n: sql<number>`cast(count(*) as integer)`,
    })
    .from(helpdeskMessages)
    .where(
      inArray(
        helpdeskMessages.ticketId,
        rows.map((row) => row.id),
      ),
    )
    .groupBy(helpdeskMessages.ticketId)
  const countByTicket = new Map(counts.map((c) => [c.ticketId, Number(c.n)]))

  return rows.map((row) => ({
    ...(toJsonModel<HelpdeskTicket>(row)),
    requesterName: nameById.get(row.requesterUserId)?.name ?? null,
    requesterEmail: nameById.get(row.requesterUserId)?.email ?? null,
    assigneeName: row.assigneeUserId
      ? (nameById.get(row.assigneeUserId)?.name ?? null)
      : null,
    messageCount: countByTicket.get(row.id) ?? 0,
  }))
}

/**
 * Lists tickets visible to the caller. Managers see the whole queue
 * (with filters); requesters see only their own.
 */
export async function listTickets(
  query: HelpdeskTicketListQuery,
  actor: HelpdeskActor,
): Promise<Paginated<HelpdeskTicketListItem>> {
  const client = await db()
  const filter = all([
    actor.isManager
      ? undefined
      : eq(helpdeskTickets.requesterUserId, actor.userId),
    query.status ? eq(helpdeskTickets.status, query.status) : undefined,
    query.kind ? eq(helpdeskTickets.kind, query.kind) : undefined,
    query.priority ? eq(helpdeskTickets.priority, query.priority) : undefined,
    query.assigneeUserId
      ? eq(helpdeskTickets.assigneeUserId, query.assigneeUserId)
      : undefined,
  ])

  const [countRow] = await client
    .select({ n: sql<number>`cast(count(*) as integer)` })
    .from(helpdeskTickets)
    .where(filter)
  const total = Number(countRow?.n) || 0

  const rows = await client
    .select()
    .from(helpdeskTickets)
    .where(filter)
    .orderBy(desc(helpdeskTickets.createdAt))
    .limit(query.perPage)
    .offset((query.page - 1) * query.perPage)

  return {
    data: await decorate(client, rows),
    meta: {
      currentPage: query.page,
      perPage: query.perPage,
      total,
      lastPage: Math.max(1, Math.ceil(total / query.perPage)),
    },
  }
}

/** One ticket with its thread; internal notes are manager-only. */
export async function getTicket(
  id: string,
  actor: HelpdeskActor,
): Promise<HelpdeskTicketDetail> {
  const client = await db()
  const ticket = await ticketOrThrow(client, id)
  assertCanRead(ticket, actor)

  const [item] = await decorate(client, [ticket])
  const messageFilter = actor.isManager
    ? eq(helpdeskMessages.ticketId, id)
    : and(
        eq(helpdeskMessages.ticketId, id),
        eq(helpdeskMessages.isInternal, false),
      )
  const messageRows = await client
    .select({
      message: helpdeskMessages,
      authorName: users.name,
    })
    .from(helpdeskMessages)
    .leftJoin(users, eq(helpdeskMessages.authorUserId, users.id))
    .where(messageFilter)
    .orderBy(asc(helpdeskMessages.createdAt))

  const messages: HelpdeskMessage[] = messageRows.map((row) => ({
    ...(toJsonModel<HelpdeskMessage>(row.message)),
    authorName: row.authorName ?? null,
  }))

  return { ...item!, messages }
}

/**
 * Opens a ticket with its first message. A parent/student may raise a
 * ticket about one of their own children only; managers may name any
 * student (e.g. reception logging a phone complaint).
 */
export async function createTicket(
  input: HelpdeskTicketCreate,
  actor: HelpdeskActor,
): Promise<HelpdeskTicketDetail> {
  const client = await db()

  if (
    input.requesterStudentId &&
    !actor.isManager &&
    !actor.childIds.includes(input.requesterStudentId)
  ) {
    throw smsForbidden('You can only raise tickets about your own children.')
  }

  const [ticket] = await client
    .insert(helpdeskTickets)
    .values({
      kind: input.kind ?? 'support',
      subject: input.subject,
      requesterUserId: actor.userId,
      requesterStudentId: input.requesterStudentId ?? null,
      departmentId: input.departmentId ?? null,
    })
    .returning()

  await client.insert(helpdeskMessages).values({
    ticketId: ticket!.id,
    authorUserId: actor.userId,
    body: input.body,
  })

  await notifyTicketCreated(
    client,
    {
      id: ticket!.id,
      subject: ticket!.subject,
      requesterUserId: ticket!.requesterUserId,
    },
    actor.userId,
    input.body,
  )

  return getTicket(ticket!.id, actor)
}

/**
 * Appends a message. The requester may reply on their own ticket; only
 * a manager may flag a note internal or move the status.
 */
export async function addMessage(
  ticketId: string,
  input: HelpdeskMessageCreate,
  actor: HelpdeskActor,
): Promise<HelpdeskTicketDetail> {
  const client = await db()
  const ticket = await ticketOrThrow(client, ticketId)
  assertCanRead(ticket, actor)

  const isInternal = input.isInternal === true
  if (isInternal) assertCanManage(actor)
  if (ticket.status === 'closed' || ticket.status === 'resolved') {
    throw smsForbidden('This ticket is closed to new messages.')
  }

  const [message] = await client
    .insert(helpdeskMessages)
    .values({
      ticketId,
      authorUserId: actor.userId,
      body: input.body,
      isInternal,
    })
    .returning({ id: helpdeskMessages.id })

  // A staff reply on an untouched ticket moves it into progress; a
  // requester reply picks it back up from "awaiting_requester".
  const nextStatus =
    actor.isManager && ticket.status === 'open'
      ? 'in_progress'
      : !actor.isManager && ticket.status === 'awaiting_requester'
        ? 'in_progress'
        : ticket.status

  await client
    .update(helpdeskTickets)
    .set({ status: nextStatus, updatedAt: new Date().toISOString() })
    .where(eq(helpdeskTickets.id, ticketId))

  await notifyTicketMessage(
    client,
    {
      id: ticket.id,
      subject: ticket.subject,
      requesterUserId: ticket.requesterUserId,
    },
    message!.id,
    actor.userId,
    input.body,
    { isManager: actor.isManager, isInternal },
  )

  return getTicket(ticketId, actor)
}

/** Manager triage: priority, status, assignee and department. */
export async function updateTicket(
  ticketId: string,
  input: HelpdeskTicketUpdate,
  actor: HelpdeskActor,
): Promise<HelpdeskTicketDetail> {
  assertCanManage(actor)
  const client = await db()
  const before = await ticketOrThrow(client, ticketId)
  const now = new Date().toISOString()

  await client
    .update(helpdeskTickets)
    .set({
      ...(input.priority !== undefined && { priority: input.priority }),
      ...(input.status !== undefined && {
        status: input.status,
        resolvedAt: input.status === 'resolved' ? now : null,
        closedAt: input.status === 'closed' ? now : null,
      }),
      ...(input.assigneeUserId !== undefined && {
        assigneeUserId: input.assigneeUserId,
      }),
      ...(input.departmentId !== undefined && {
        departmentId: input.departmentId,
      }),
      updatedAt: now,
    })
    .where(eq(helpdeskTickets.id, ticketId))

  const ticketRef = {
    id: before.id,
    subject: before.subject,
    requesterUserId: before.requesterUserId,
  }
  // Only a real transition notifies; re-saving the same status is quiet.
  if (input.status !== undefined && input.status !== before.status) {
    await notifyTicketStatus(client, ticketRef, input.status, actor.userId)
  }
  if (input.assigneeUserId && input.assigneeUserId !== before.assigneeUserId) {
    await notifyTicketAssigned(
      client,
      ticketRef,
      input.assigneeUserId,
      actor.userId,
    )
  }

  return getTicket(ticketId, actor)
}
