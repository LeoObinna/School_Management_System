/**
 * Security & safety tables (requirements §5.5 / §6.3 / §6.4 / §19).
 *
 * The gate module is deliberately record-only: staff and students scan
 * in/out, guards verify an authorised pick-up person, visitors are
 * logged, incidents are recorded and escalated, and an emergency
 * alert exposes a live on-campus list. None of these tables touch
 * grades, fees or medical records, keeping the security role's
 * minimum-data boundary.
 *
 * D1/SQLite conventions (v2.0 spec): TEXT ids, TEXT ISO-8601
 * timestamps, TEXT YYYY-MM-DD dates, INTEGER booleans.
 */
import {
  sqliteTable,
  text,
  integer,
  uniqueIndex,
  index,
} from 'drizzle-orm/sqlite-core'
import { users } from './core'
import { classes } from './academics'
import { staffProfiles, students, teachers } from './people'
import {
  gateDirectionEnum,
  gateMethodEnum,
  staffGatePersonTypeEnum,
  pickupAuthorizationStatusEnum,
  visitorStatusEnum,
  visitorPreRegistrationStatusEnum,
  incidentSeverityEnum,
  incidentStatusEnum,
  emergencyTypeEnum,
  emergencyStatusEnum,
} from './enums'

// ---------------------------------------------------------------------------
// Staff gate attendance (Module A)
// ---------------------------------------------------------------------------
export const staffGateLogs = sqliteTable(
  'staff_gate_logs',
  {
    id: text('id')
      .primaryKey()
      .$defaultFn(() => crypto.randomUUID()),
    personType: staffGatePersonTypeEnum('person_type').notNull(),
    teacherId: text('teacher_id').references(() => teachers.id, {
      onDelete: 'cascade',
    }),
    staffProfileId: text('staff_profile_id').references(
      () => staffProfiles.id,
      { onDelete: 'cascade' },
    ),
    direction: gateDirectionEnum('direction').notNull(),
    method: gateMethodEnum('method').notNull().default('scan'),
    occurredAt: text('occurred_at').notNull(),
    recordedById: text('recorded_by_id').references(() => users.id, {
      onDelete: 'set null',
    }),
    notes: text('notes'),
    createdAt: text('created_at')
      .$defaultFn(() => new Date().toISOString())
      .notNull(),
  },
  (t) => ({
    personIdx: index('staff_gate_person_idx').on(t.personType, t.teacherId, t.staffProfileId),
    dayIdx: index('staff_gate_day_idx').on(t.occurredAt),
  }),
)

// ---------------------------------------------------------------------------
// Authorised pick-up persons (Module B setup) — defined before student
// gate logs so an outbound scan can reference the authorisation used.
// ---------------------------------------------------------------------------
export const pickupAuthorizations = sqliteTable(
  'pickup_authorizations',
  {
    id: text('id')
      .primaryKey()
      .$defaultFn(() => crypto.randomUUID()),
    studentId: text('student_id')
      .notNull()
      .references(() => students.id, { onDelete: 'cascade' }),
    name: text('name').notNull(),
    relationship: text('relationship').notNull(),
    phone: text('phone'),
    photoObjectKey: text('photo_object_key'),
    idDocumentObjectKey: text('id_document_object_key'),
    status: pickupAuthorizationStatusEnum('status')
      .default('pending')
      .notNull(),
    isOneTime: integer('is_one_time', { mode: 'boolean' })
      .default(false)
      .notNull(),
    accessCode: text('access_code'),
    // Scannable QR credential (requirements §5.5). Opaque, high-entropy
    // token distinct from the short human-readable PIN in access_code.
    qrToken: text('qr_token'),
    qrTokenExpiresAt: text('qr_token_expires_at'),
    validFrom: text('valid_from'),
    validUntil: text('valid_until'),
    createdById: text('created_by_id').references(() => users.id, {
      onDelete: 'set null',
    }),
    verifiedById: text('verified_by_id').references(() => users.id, {
      onDelete: 'set null',
    }),
    verifiedAt: text('verified_at'),
    notes: text('notes'),
    createdAt: text('created_at')
      .$defaultFn(() => new Date().toISOString())
      .notNull(),
    updatedAt: text('updated_at')
      .$defaultFn(() => new Date().toISOString())
      .notNull(),
  },
  (t) => ({
    studentIdx: index('pickup_auth_student_idx').on(t.studentId),
    statusIdx: index('pickup_auth_status_idx').on(t.status),
    qrTokenIdx: uniqueIndex('pickup_auth_qr_token_idx').on(t.qrToken),
  }),
)

// ---------------------------------------------------------------------------
// Student drop-off / pick-up gate log (Module B)
// ---------------------------------------------------------------------------
export const studentGateLogs = sqliteTable(
  'student_gate_logs',
  {
    id: text('id')
      .primaryKey()
      .$defaultFn(() => crypto.randomUUID()),
    studentId: text('student_id')
      .notNull()
      .references(() => students.id, { onDelete: 'cascade' }),
    direction: gateDirectionEnum('direction').notNull(),
    method: gateMethodEnum('method').notNull().default('scan'),
    occurredAt: text('occurred_at').notNull(),
    recordedById: text('recorded_by_id').references(() => users.id, {
      onDelete: 'set null',
    }),
    pickupAuthorizationId: text('pickup_authorization_id').references(
      () => pickupAuthorizations.id,
      { onDelete: 'set null' },
    ),
    notes: text('notes'),
    createdAt: text('created_at')
      .$defaultFn(() => new Date().toISOString())
      .notNull(),
  },
  (t) => ({
    studentIdx: index('student_gate_student_idx').on(t.studentId, t.occurredAt),
    dayIdx: index('student_gate_day_idx').on(t.occurredAt),
  }),
)

// ---------------------------------------------------------------------------
// Visitor management (Module C)
// ---------------------------------------------------------------------------
export const visitorLogs = sqliteTable(
  'visitor_logs',
  {
    id: text('id')
      .primaryKey()
      .$defaultFn(() => crypto.randomUUID()),
    visitorName: text('visitor_name').notNull(),
    phone: text('phone'),
    organization: text('organization'),
    purpose: text('purpose').notNull(),
    hostName: text('host_name'),
    badgeNumber: text('badge_number'),
    photoObjectKey: text('photo_object_key'),
    status: visitorStatusEnum('status').default('on_site').notNull(),
    checkInAt: text('check_in_at').notNull(),
    checkOutAt: text('check_out_at'),
    recordedById: text('recorded_by_id').references(() => users.id, {
      onDelete: 'set null',
    }),
    notes: text('notes'),
    createdAt: text('created_at')
      .$defaultFn(() => new Date().toISOString())
      .notNull(),
    updatedAt: text('updated_at')
      .$defaultFn(() => new Date().toISOString())
      .notNull(),
  },
  (t) => ({
    statusIdx: index('visitor_logs_status_idx').on(t.status),
    dayIdx: index('visitor_logs_checkin_idx').on(t.checkInAt),
  }),
)

// ---------------------------------------------------------------------------
// Visitor pre-registration (requirements §5.5 / §6.3)
//
// A host registers an expected visitor in advance; the guard checks them
// in at the gate, which creates the normal visitor_logs row (and badge)
// and links back here. This is the missing half of the receptionist
// "visitor logging" capability.
// ---------------------------------------------------------------------------
export const visitorPreRegistrations = sqliteTable(
  'visitor_pre_registrations',
  {
    id: text('id')
      .primaryKey()
      .$defaultFn(() => crypto.randomUUID()),
    visitorName: text('visitor_name').notNull(),
    phone: text('phone'),
    organization: text('organization'),
    purpose: text('purpose').notNull(),
    hostName: text('host_name').notNull(),
    expectedAt: text('expected_at').notNull(),
    expectedUntil: text('expected_until'),
    status: visitorPreRegistrationStatusEnum('status')
      .default('expected')
      .notNull(),
    /** Short code the visitor quotes at the gate. */
    referenceCode: text('reference_code').notNull(),
    visitorLogId: text('visitor_log_id').references(() => visitorLogs.id, {
      onDelete: 'set null',
    }),
    notes: text('notes'),
    createdById: text('created_by_id').references(() => users.id, {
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
    statusIdx: index('visitor_pre_reg_status_idx').on(t.status),
    expectedIdx: index('visitor_pre_reg_expected_idx').on(t.expectedAt),
    codeIdx: uniqueIndex('visitor_pre_reg_code_idx').on(t.referenceCode),
  }),
)

// ---------------------------------------------------------------------------
// Incident / security log (Module D)
// ---------------------------------------------------------------------------
export const incidentReports = sqliteTable(
  'incident_reports',
  {
    id: text('id')
      .primaryKey()
      .$defaultFn(() => crypto.randomUUID()),
    title: text('title').notNull(),
    description: text('description').notNull(),
    severity: incidentSeverityEnum('severity').default('medium').notNull(),
    status: incidentStatusEnum('status').default('open').notNull(),
    occurredAt: text('occurred_at').notNull(),
    location: text('location'),
    studentId: text('student_id').references(() => students.id, {
      onDelete: 'set null',
    }),
    staffProfileId: text('staff_profile_id').references(
      () => staffProfiles.id,
      { onDelete: 'set null' },
    ),
    photoObjectKey: text('photo_object_key'),
    reportedById: text('reported_by_id').references(() => users.id, {
      onDelete: 'set null',
    }),
    escalated: integer('escalated', { mode: 'boolean' })
      .default(false)
      .notNull(),
    resolutionNotes: text('resolution_notes'),
    resolvedAt: text('resolved_at'),
    createdAt: text('created_at')
      .$defaultFn(() => new Date().toISOString())
      .notNull(),
    updatedAt: text('updated_at')
      .$defaultFn(() => new Date().toISOString())
      .notNull(),
  },
  (t) => ({
    statusIdx: index('incident_reports_status_idx').on(t.status, t.severity),
    dayIdx: index('incident_reports_day_idx').on(t.occurredAt),
  }),
)

// ---------------------------------------------------------------------------
// Emergency alerts + class head-count confirmations (§6.9)
// ---------------------------------------------------------------------------
export const emergencyAlerts = sqliteTable(
  'emergency_alerts',
  {
    id: text('id')
      .primaryKey()
      .$defaultFn(() => crypto.randomUUID()),
    type: emergencyTypeEnum('type').notNull(),
    message: text('message').notNull(),
    status: emergencyStatusEnum('status').default('active').notNull(),
    startedById: text('started_by_id').references(() => users.id, {
      onDelete: 'set null',
    }),
    startedAt: text('started_at').notNull(),
    resolvedById: text('resolved_by_id').references(() => users.id, {
      onDelete: 'set null',
    }),
    resolvedAt: text('resolved_at'),
    createdAt: text('created_at')
      .$defaultFn(() => new Date().toISOString())
      .notNull(),
  },
  (t) => ({
    statusIdx: index('emergency_alerts_status_idx').on(t.status),
  }),
)

export const emergencyHeadcounts = sqliteTable(
  'emergency_headcounts',
  {
    id: text('id')
      .primaryKey()
      .$defaultFn(() => crypto.randomUUID()),
    emergencyAlertId: text('emergency_alert_id')
      .notNull()
      .references(() => emergencyAlerts.id, { onDelete: 'cascade' }),
    classId: text('class_id')
      .notNull()
      .references(() => classes.id, { onDelete: 'cascade' }),
    teacherId: text('teacher_id').references(() => teachers.id, {
      onDelete: 'set null',
    }),
    expectedCount: integer('expected_count').notNull(),
    presentCount: integer('present_count').notNull(),
    notes: text('notes'),
    confirmedAt: text('confirmed_at').notNull(),
    createdAt: text('created_at')
      .$defaultFn(() => new Date().toISOString())
      .notNull(),
  },
  (t) => ({
    alertClassUnique: uniqueIndex('emergency_headcounts_unique_idx').on(
      t.emergencyAlertId,
      t.classId,
    ),
  }),
)
