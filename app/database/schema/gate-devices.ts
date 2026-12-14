/**
 * Gate devices and offline sync ledger (requirements §5.5 / §6.3 /
 * Phase 6).
 *
 * A physical gate reader registers once and receives an opaque device
 * token. Only the SHA-256 hash is stored, so a database leak does not
 * expose usable credentials. While offline the device queues movements
 * and replays them with a stable `clientEventId`; the unique
 * `(device_id, client_event_id)` index makes replay idempotent.
 *
 * The server never trusts the queue blindly: student releases are
 * refused offline (a pick-up authorization check is required), and every
 * accepted event is written into the same authoritative gate log tables
 * the online flow uses.
 */
import {
  index,
  sqliteTable,
  text,
  uniqueIndex,
} from 'drizzle-orm/sqlite-core'
import { users } from './core'
import { students, staffProfiles, teachers } from './people'
import {
  gateDeviceStatusEnum,
  gateDirectionEnum,
  gateMethodEnum,
  gateSyncEventStatusEnum,
  gateSyncEventTypeEnum,
  staffGatePersonTypeEnum,
} from './enums'

export const gateDevices = sqliteTable(
  'gate_devices',
  {
    id: text('id')
      .primaryKey()
      .$defaultFn(() => crypto.randomUUID()),
    name: text('name').notNull(),
    location: text('location'),
    serialNumber: text('serial_number'),
    status: gateDeviceStatusEnum('status').default('active').notNull(),
    /** SHA-256 of the device token. The plaintext is shown once. */
    tokenHash: text('token_hash').notNull(),
    /** First characters of the token so an operator can identify it. */
    tokenPrefix: text('token_prefix').notNull(),
    lastSeenAt: text('last_seen_at'),
    registeredById: text('registered_by_id').references(() => users.id, {
      onDelete: 'set null',
    }),
    createdAt: text('created_at')
      .$defaultFn(() => new Date().toISOString())
      .notNull(),
    updatedAt: text('updated_at')
      .$defaultFn(() => new Date().toISOString())
      .notNull(),
  },
  (t) => ({
    statusIdx: index('gate_devices_status_idx').on(t.status),
    serialIdx: uniqueIndex('gate_devices_serial_idx').on(t.serialNumber),
  }),
)

export const gateSyncEvents = sqliteTable(
  'gate_sync_events',
  {
    id: text('id')
      .primaryKey()
      .$defaultFn(() => crypto.randomUUID()),
    deviceId: text('device_id')
      .notNull()
      .references(() => gateDevices.id, { onDelete: 'cascade' }),
    clientEventId: text('client_event_id').notNull(),
    eventType: gateSyncEventTypeEnum('event_type').notNull(),
    status: gateSyncEventStatusEnum('status').notNull(),
    direction: gateDirectionEnum('direction').notNull(),
    method: gateMethodEnum('method').default('scan').notNull(),
    staffPersonType: staffGatePersonTypeEnum('staff_person_type'),
    studentId: text('student_id').references(() => students.id, {
      onDelete: 'set null',
    }),
    teacherId: text('teacher_id').references(() => teachers.id, {
      onDelete: 'set null',
    }),
    staffProfileId: text('staff_profile_id').references(
      () => staffProfiles.id,
      { onDelete: 'set null' },
    ),
    occurredAt: text('occurred_at').notNull(),
    /** Why a conflict/rejection happened; null when accepted/duplicate. */
    reason: text('reason'),
    /** Original device payload for audit and dispute resolution. */
    payloadJson: text('payload_json').notNull(),
    processedAt: text('processed_at').notNull(),
    createdAt: text('created_at')
      .$defaultFn(() => new Date().toISOString())
      .notNull(),
  },
  (t) => ({
    replayIdx: uniqueIndex('gate_sync_events_replay_idx').on(
      t.deviceId,
      t.clientEventId,
    ),
    deviceIdx: index('gate_sync_events_device_idx').on(
      t.deviceId,
      t.processedAt,
    ),
    statusIdx: index('gate_sync_events_status_idx').on(t.status),
  }),
)
