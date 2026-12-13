/**
 * Shared approval requests (Phase 27).
 *
 * A request stores an immutable payload hash for one proposed action and
 * an ordered list of approver-role steps. Fee changes, budgets, payroll,
 * contracts, report cards, exam papers and documents reuse this instead
 * of maintaining separate approval histories.
 */
import {
  sqliteTable,
  text,
  integer,
  uniqueIndex,
  index,
} from 'drizzle-orm/sqlite-core'
import { users } from './core'
import { campuses } from './campus'

export const approvalRequests = sqliteTable(
  'approval_requests',
  {
    id: text('id')
      .primaryKey()
      .$defaultFn(() => crypto.randomUUID()),
    campusId: text('campus_id').references(() => campuses.id, {
      onDelete: 'restrict',
    }),
    resourceType: text('resource_type').notNull(),
    resourceId: text('resource_id').notNull(),
    requestKind: text('request_kind').notNull(),
    status: text('status').default('pending').notNull(),
    payloadHash: text('payload_hash').notNull(),
    requestedBy: text('requested_by')
      .notNull()
      .references(() => users.id, { onDelete: 'restrict' }),
    requestedAt: text('requested_at').notNull(),
    completedAt: text('completed_at'),
    createdAt: text('created_at')
      .$defaultFn(() => new Date().toISOString())
      .notNull(),
    updatedAt: text('updated_at')
      .$defaultFn(() => new Date().toISOString())
      .notNull(),
  },
  (t) => ({
    resourceIdx: index('approval_requests_resource_idx').on(
      t.resourceType,
      t.resourceId,
    ),
    statusIdx: index('approval_requests_status_idx').on(
      t.status,
      t.requestedAt,
    ),
  }),
)

export const approvalSteps = sqliteTable(
  'approval_steps',
  {
    id: text('id')
      .primaryKey()
      .$defaultFn(() => crypto.randomUUID()),
    requestId: text('request_id')
      .notNull()
      .references(() => approvalRequests.id, { onDelete: 'cascade' }),
    sequence: integer('sequence').notNull(),
    requiredRoleSlug: text('required_role_slug').notNull(),
    status: text('status').default('pending').notNull(),
    decidedBy: text('decided_by').references(() => users.id, {
      onDelete: 'set null',
    }),
    decidedAt: text('decided_at'),
    notes: text('notes'),
    createdAt: text('created_at')
      .$defaultFn(() => new Date().toISOString())
      .notNull(),
    updatedAt: text('updated_at')
      .$defaultFn(() => new Date().toISOString())
      .notNull(),
  },
  (t) => ({
    requestSequenceIdx: uniqueIndex(
      'approval_steps_request_sequence_idx',
    ).on(t.requestId, t.sequence),
  }),
)
