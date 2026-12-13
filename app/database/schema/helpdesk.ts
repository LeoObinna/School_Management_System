/**
 * Helpdesk and complaints (Phase 4, spec §5.8).
 *
 * A ticket is the complaint/support case; `helpdesk_messages` is the
 * append-only thread (requester replies and staff responses, with
 * internal-only notes never shown to the requester). The requester is
 * always the caller for parent/student tickets — admin triage uses
 * `helpdesk.manage`.
 */
import {
  sqliteTable,
  text,
  integer,
  index,
} from 'drizzle-orm/sqlite-core'
import { users } from './core'
import { students } from './people'
import { departments } from './campus'
import {
  helpdeskTicketKindEnum,
  helpdeskPriorityEnum,
  helpdeskStatusEnum,
} from './enums'

export const helpdeskTickets = sqliteTable(
  'helpdesk_tickets',
  {
    id: text('id')
      .primaryKey()
      .$defaultFn(() => crypto.randomUUID()),
    kind: helpdeskTicketKindEnum('kind').default('support').notNull(),
    subject: text('subject').notNull(),
    requesterUserId: text('requester_user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    /** Set when the ticket is about one of the caller's linked children. */
    requesterStudentId: text('requester_student_id').references(
      () => students.id,
      { onDelete: 'set null' },
    ),
    departmentId: text('department_id').references(() => departments.id, {
      onDelete: 'set null',
    }),
    assigneeUserId: text('assignee_user_id').references(() => users.id, {
      onDelete: 'set null',
    }),
    priority: helpdeskPriorityEnum('priority').default('normal').notNull(),
    status: helpdeskStatusEnum('status').default('open').notNull(),
    resolvedAt: text('resolved_at'),
    closedAt: text('closed_at'),
    createdAt: text('created_at')
      .$defaultFn(() => new Date().toISOString())
      .notNull(),
    updatedAt: text('updated_at')
      .$defaultFn(() => new Date().toISOString())
      .notNull(),
  },
  (t) => ({
    statusIdx: index('helpdesk_tickets_status_idx').on(t.status, t.createdAt),
    requesterIdx: index('helpdesk_tickets_requester_idx').on(
      t.requesterUserId,
      t.status,
    ),
    assigneeIdx: index('helpdesk_tickets_assignee_idx').on(t.assigneeUserId),
  }),
)

export const helpdeskMessages = sqliteTable(
  'helpdesk_messages',
  {
    id: text('id')
      .primaryKey()
      .$defaultFn(() => crypto.randomUUID()),
    ticketId: text('ticket_id')
      .notNull()
      .references(() => helpdeskTickets.id, { onDelete: 'cascade' }),
    authorUserId: text('author_user_id').references(() => users.id, {
      onDelete: 'set null',
    }),
    body: text('body').notNull(),
    /** Internal staff note — never serialized to the requester. */
    isInternal: integer('is_internal', { mode: 'boolean' })
      .default(false)
      .notNull(),
    createdAt: text('created_at')
      .$defaultFn(() => new Date().toISOString())
      .notNull(),
  },
  (t) => ({
    ticketIdx: index('helpdesk_messages_ticket_idx').on(t.ticketId, t.createdAt),
  }),
)
