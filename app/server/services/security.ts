/**
 * Security & safety services (requirements §5.5 / §6.3 / §6.4 / §19).
 *
 * Record-only gate module:
 *  - staff attendance (scan/manual, lateness helper)
 *  - student drop-off / pick-up, gated by an approved pick-up person
 *  - visitor register
 *  - incident log with escalation/resolution
 *  - emergency alerts + class head-count confirmations + live campus list
 *
 * Routes enforce the `security.*` permission slugs; this service adds
 * row-level scoping (parents see only their children; teachers see only
 * incidents they reported) and the business invariants (a child is
 * released only to an approved, in-window pick-up person).
 */
import {
  and,
  asc,
  desc,
  eq,
  inArray,
  isNotNull,
  isNull,
  like,
  or,
  sql,
  type SQL,
} from 'drizzle-orm'
import { alias } from 'drizzle-orm/sqlite-core'
import QRCode from 'qrcode'
import {
  attendanceRecords,
  attendanceSessions,
  classes,
  emergencyAlerts,
  emergencyHeadcounts,
  incidentReports,
  notifications,
  parents,
  permissions,
  pickupAuthorizations,
  rolePermissions,
  staffGateLogs,
  staffLeaveRequests,
  staffProfiles,
  studentEnrollments,
  studentGateLogs,
  studentParents,
  students,
  teacherClassAssignments,
  teachers,
  userRoles,
  users,
  visitorLogs,
  visitorPreRegistrations,
} from '../../database/schema'
import type {
  EmergencyCreate,
  EmergencyHeadcountInput,
  EmergencyListQuery,
  EmergencyNotifyParents,
  IncidentCreate,
  IncidentListQuery,
  IncidentUpdate,
  PickupAuthorizationCreate,
  PickupAuthorizationListQuery,
  PickupAuthorizationReview,
  PickupAuthorizationUpdate,
  PickupQrIssue,
  StaffGateLogCreate,
  StaffGateLogListQuery,
  StudentGateLogCreate,
  StudentGateLogListQuery,
  VisitorCreate,
  VisitorListQuery,
  VisitorPreRegistrationCheckIn,
  VisitorPreRegistrationCreate,
  VisitorPreRegistrationListQuery,
} from '../../shared/schemas'
import type {
  AttendanceCrossCheckRow,
  AttendanceGateCrossCheck,
  CampusPresence,
  CampusPresencePerson,
  EmergencyAlertItem,
  EmergencyHeadcount,
  EmergencyParentNotificationResult,
  IncidentReportItem,
  Paginated,
  PickupAuthorizationItem,
  PickupQrCredential,
  SecurityOverview,
  StaffGateLogListItem,
  StudentGateLogListItem,
  VisitorLogItem,
  VisitorPreRegistrationItem,
} from '../../shared/types'
import {
  smsConflict,
  smsFieldError,
  smsForbidden,
  smsNotFound,
} from '../utils/http-errors'
import type { ActorProfile } from '../utils/auth/actor'
import type { SmsDb } from '../utils/pagination'
import { toJsonModel } from '../utils/serialize'

async function db(): Promise<SmsDb> {
  return (await import('../utils/db')).db
}

const DEFAULT_DAY_START = '07:30'

/** Today as YYYY-MM-DD (UTC — gate timestamps are stored ISO-8601 UTC). */
export function todayIso(): string {
  return new Date().toISOString().slice(0, 10)
}

/**
 * Pure lateness check: true when the `HH:MM` part of an ISO timestamp is
 * later than the school's official day-start time. Exported for tests.
 */
export function isLateCheckIn(
  occurredAtIso: string,
  startTime: string = DEFAULT_DAY_START,
): boolean {
  const time = occurredAtIso.slice(11, 16)
  if (!/^\d{2}:\d{2}$/.test(time)) return false
  return time > startTime
}

/** Generates a 6-digit pick-up PIN (guard verifies it at the gate). */
export function generatePickupCode(length = 6): string {
  const digits = '0123456789'
  const bytes = new Uint8Array(length)
  crypto.getRandomValues(bytes)
  return Array.from(bytes, (b) => digits[b % digits.length]).join('')
}

export interface StaffDaySummary {
  firstIn: string | null
  lastOut: string | null
  hoursWorked: number
  late: boolean
  earlyDeparture: boolean
}

/**
 * Pure per-staff day summary for the gate module (§5.5 Module A):
 * first in, last out, hours worked, lateness and early departure.
 */
export function summarizeStaffDay(
  logs: Array<{ direction: 'in' | 'out'; occurredAt: string }>,
  startTime: string = DEFAULT_DAY_START,
  endTime: string = '15:00',
): StaffDaySummary {
  const ordered = [...logs].sort((a, b) =>
    a.occurredAt < b.occurredAt ? -1 : a.occurredAt > b.occurredAt ? 1 : 0,
  )
  const firstIn = ordered.find((l) => l.direction === 'in')?.occurredAt ?? null
  const outLogs = ordered.filter((l) => l.direction === 'out')
  const lastOut = outLogs.at(-1)?.occurredAt ?? null
  let hoursWorked = 0
  if (firstIn && lastOut && lastOut > firstIn) {
    hoursWorked =
      Math.round(
        ((new Date(lastOut).getTime() - new Date(firstIn).getTime()) /
          3_600_000) *
          100,
      ) / 100
  }
  return {
    firstIn,
    lastOut,
    hoursWorked,
    late: firstIn ? isLateCheckIn(firstIn, startTime) : false,
    earlyDeparture: lastOut ? lastOut.slice(11, 16) < endTime : false,
  }
}

/** Net presence from a chronological list of in/out directions. */
export function latestDirection(input: {
  direction: 'in' | 'out'
  occurredAt: string
}[]): 'in' | 'out' | null {
  if (input.length === 0) return null
  const latest = [...input].sort((a, b) =>
    a.occurredAt < b.occurredAt ? 1 : a.occurredAt > b.occurredAt ? -1 : 0,
  )[0]
  return latest?.direction ?? null
}

function countExpr() {
  return sql<number>`cast(count(*) as integer)`
}

function dateLike(column: Parameters<typeof like>[0], date: string) {
  return like(column, `${date}%`)
}

// ---------------------------------------------------------------------------
// Staff gate attendance
// ---------------------------------------------------------------------------

function staffLogSelect(client: SmsDb) {
  return client
    .select({
      log: staffGateLogs,
      teacherFirst: teachers.firstName,
      teacherLast: teachers.lastName,
      teacherNo: teachers.staffNumber,
      staffFirst: staffProfiles.firstName,
      staffLast: staffProfiles.lastName,
      staffNo: staffProfiles.staffNumber,
      recordedByName: users.name,
    })
    .from(staffGateLogs)
    .leftJoin(teachers, eq(staffGateLogs.teacherId, teachers.id))
    .leftJoin(staffProfiles, eq(staffGateLogs.staffProfileId, staffProfiles.id))
    .leftJoin(users, eq(staffGateLogs.recordedById, users.id))
}

function mapStaffLog(row: {
  log: typeof staffGateLogs.$inferSelect
  teacherFirst: string | null
  teacherLast: string | null
  teacherNo: string | null
  staffFirst: string | null
  staffLast: string | null
  staffNo: string | null
  recordedByName: string | null
}): StaffGateLogListItem {
  const isTeacher = row.log.personType === 'teacher'
  const first = isTeacher ? row.teacherFirst : row.staffFirst
  const last = isTeacher ? row.teacherLast : row.staffLast
  return toJsonModel<StaffGateLogListItem>({
    ...row.log,
    personName: [first, last].filter(Boolean).join(' ') || 'Unknown',
    staffNumber: isTeacher ? row.teacherNo : row.staffNo,
    recordedByName: row.recordedByName ?? null,
  })
}

export async function listStaffGateLogs(
  query: StaffGateLogListQuery,
): Promise<Paginated<StaffGateLogListItem>> {
  const client = await db()
  const filter = and(
    query.date ? dateLike(staffGateLogs.occurredAt, query.date) : undefined,
    query.direction ? eq(staffGateLogs.direction, query.direction) : undefined,
    query.personType ? eq(staffGateLogs.personType, query.personType) : undefined,
  )
  const totalRows = await client
    .select({ n: countExpr() })
    .from(staffGateLogs)
    .where(filter)
  const total = Number(totalRows[0]?.n) || 0
  const rows = await staffLogSelect(client)
    .where(filter)
    .orderBy(desc(staffGateLogs.occurredAt))
    .limit(query.perPage)
    .offset((query.page - 1) * query.perPage)
  return {
    data: rows.map(mapStaffLog),
    meta: {
      currentPage: query.page,
      perPage: query.perPage,
      total,
      lastPage: Math.max(1, Math.ceil(total / query.perPage)),
    },
  }
}

export async function recordStaffGateLog(
  input: StaffGateLogCreate,
  actor: ActorProfile,
): Promise<StaffGateLogListItem> {
  const client = await db()
  if (input.personType === 'teacher') {
    const [row] = await client
      .select({ id: teachers.id })
      .from(teachers)
      .where(eq(teachers.id, input.teacherId!))
      .limit(1)
    if (!row) throw smsFieldError('teacherId', 'Teacher not found.')
  } else {
    const [row] = await client
      .select({ id: staffProfiles.id })
      .from(staffProfiles)
      .where(eq(staffProfiles.id, input.staffProfileId!))
      .limit(1)
    if (!row) throw smsFieldError('staffProfileId', 'Staff member not found.')
  }
  const [created] = await client
    .insert(staffGateLogs)
    .values({
      personType: input.personType,
      teacherId: input.personType === 'teacher' ? input.teacherId! : null,
      staffProfileId:
        input.personType === 'staff' ? input.staffProfileId! : null,
      direction: input.direction,
      method: input.method,
      occurredAt: input.occurredAt ?? new Date().toISOString(),
      recordedById: actor.userId,
      notes: input.notes ?? null,
    })
    .returning({ id: staffGateLogs.id })
  if (!created) throw smsFieldError('form', 'Gate log could not be saved.')
  const [row] = await staffLogSelect(client)
    .where(eq(staffGateLogs.id, created.id))
    .limit(1)
  return mapStaffLog(row!)
}

// ---------------------------------------------------------------------------
// Student drop-off / pick-up
// ---------------------------------------------------------------------------

function studentLogSelect(client: SmsDb) {
  const pickupUser = alias(users, 'pickup_user')
  return client
    .select({
      log: studentGateLogs,
      studentFirst: students.firstName,
      studentLast: students.lastName,
      admissionNumber: students.admissionNumber,
      className: classes.name,
      recordedByName: pickupUser.name,
      pickupPersonName: pickupAuthorizations.name,
    })
    .from(studentGateLogs)
    .innerJoin(students, eq(studentGateLogs.studentId, students.id))
    .leftJoin(classes, eq(students.currentClassId, classes.id))
    .leftJoin(pickupUser, eq(studentGateLogs.recordedById, pickupUser.id))
    .leftJoin(
      pickupAuthorizations,
      eq(studentGateLogs.pickupAuthorizationId, pickupAuthorizations.id),
    )
}

function mapStudentLog(row: {
  log: typeof studentGateLogs.$inferSelect
  studentFirst: string
  studentLast: string
  admissionNumber: string
  className: string | null
  recordedByName: string | null
  pickupPersonName: string | null
}): StudentGateLogListItem {
  return toJsonModel<StudentGateLogListItem>({
    ...row.log,
    studentName: `${row.studentFirst} ${row.studentLast}`,
    admissionNumber: row.admissionNumber,
    className: row.className ?? null,
    recordedByName: row.recordedByName ?? null,
    pickupPersonName: row.pickupPersonName ?? null,
  })
}

export async function listStudentGateLogs(
  query: StudentGateLogListQuery,
  actor: ActorProfile,
): Promise<Paginated<StudentGateLogListItem>> {
  const client = await db()
  if (!actor.isStaff) {
    // Parents may only see their own children's gate events.
    if (actor.children.length === 0) {
      return emptyPage(query.page, query.perPage)
    }
  }
  const filter = and(
    query.date ? dateLike(studentGateLogs.occurredAt, query.date) : undefined,
    query.direction
      ? eq(studentGateLogs.direction, query.direction)
      : undefined,
    query.studentId
      ? eq(studentGateLogs.studentId, query.studentId)
      : undefined,
    !actor.isStaff ? inArray(studentGateLogs.studentId, actor.children) : undefined,
  )
  const totalRows = await client
    .select({ n: countExpr() })
    .from(studentGateLogs)
    .where(filter)
  const total = Number(totalRows[0]?.n) || 0
  const rows = await studentLogSelect(client)
    .where(filter)
    .orderBy(desc(studentGateLogs.occurredAt))
    .limit(query.perPage)
    .offset((query.page - 1) * query.perPage)
  return {
    data: rows.map(mapStudentLog),
    meta: {
      currentPage: query.page,
      perPage: query.perPage,
      total,
      lastPage: Math.max(1, Math.ceil(total / query.perPage)),
    },
  }
}

export async function recordStudentGateLog(
  input: StudentGateLogCreate,
  actor: ActorProfile,
): Promise<StudentGateLogListItem> {
  const client = await db()
  const [student] = await client
    .select({ id: students.id })
    .from(students)
    .where(eq(students.id, input.studentId))
    .limit(1)
  if (!student) throw smsFieldError('studentId', 'Student not found.')

  let authorizationId: string | null = null
  if (input.direction === 'out') {
    // Golden rule: a child is released only to an authorised person.
    if (!input.pickupAuthorizationId) {
      throw smsFieldError(
        'pickupAuthorizationId',
        'An approved pick-up authorisation is required to release a child.',
      )
    }
    const [auth] = await client
      .select()
      .from(pickupAuthorizations)
      .where(
        and(
          eq(pickupAuthorizations.id, input.pickupAuthorizationId),
          eq(pickupAuthorizations.studentId, input.studentId),
        ),
      )
      .limit(1)
    if (!auth) {
      throw smsFieldError('pickupAuthorizationId', 'Authorisation not found.')
    }
    if (auth.status !== 'approved') {
      throw smsForbidden('This pick-up person is not approved for release.')
    }
    const nowIso = input.occurredAt ?? new Date().toISOString()
    if (auth.validFrom && nowIso < auth.validFrom) {
      throw smsForbidden('This authorisation is not yet valid.')
    }
    if (auth.validUntil && nowIso > auth.validUntil) {
      throw smsForbidden('This authorisation has expired.')
    }
    authorizationId = auth.id
    if (auth.isOneTime) {
      await client
        .update(pickupAuthorizations)
        .set({ status: 'revoked', updatedAt: new Date().toISOString() })
        .where(eq(pickupAuthorizations.id, auth.id))
    }
  }

  const [created] = await client
    .insert(studentGateLogs)
    .values({
      studentId: input.studentId,
      direction: input.direction,
      method: input.method,
      occurredAt: input.occurredAt ?? new Date().toISOString(),
      recordedById: actor.userId,
      pickupAuthorizationId: authorizationId,
      notes: input.notes ?? null,
    })
    .returning({ id: studentGateLogs.id })
  if (!created) throw smsFieldError('form', 'Gate log could not be saved.')

  // Parent arrival/pick-up alert (best effort — never fail the scan if
  // notification delivery has a problem).
  try {
    const parentUsers = await client
      .select({ userId: users.id })
      .from(studentParents)
      .innerJoin(parents, eq(studentParents.parentId, parents.id))
      .innerJoin(users, eq(parents.userId, users.id))
      .where(
        and(
          eq(studentParents.studentId, input.studentId),
          eq(parents.isActive, true),
          isNull(parents.deletedAt),
          eq(users.isActive, true),
          isNull(users.deletedAt),
        ),
      )
    if (parentUsers.length > 0) {
      const [studentName] = await client
        .select({ first: students.firstName, last: students.lastName })
        .from(students)
        .where(eq(students.id, input.studentId))
        .limit(1)
      const name = studentName
        ? `${studentName.first} ${studentName.last}`
        : 'Your child'
      const isArrival = input.direction === 'in'
      const time = (input.occurredAt ?? new Date().toISOString()).slice(11, 16)
      await client.insert(notifications).values(
        parentUsers.map((parent) => ({
          userId: parent.userId,
          type: 'student_gate',
          title: isArrival
            ? `Arrival recorded — ${name}`
            : `Pick-up recorded — ${name}`,
          body: isArrival
            ? `${name} was scanned in at ${time}.`
            : `${name} was released at ${time} to an authorised pick-up person.`,
          link: '/portal/parent',
        })),
      )
    }
  } catch (error) {
    console.error('[security] failed to create gate notification:', error)
  }

  const [row] = await studentLogSelect(client)
    .where(eq(studentGateLogs.id, created.id))
    .limit(1)
  return mapStudentLog(row!)
}

// ---------------------------------------------------------------------------
// Authorised pick-up persons
// ---------------------------------------------------------------------------

function pickupSelect(client: SmsDb) {
  const creator = alias(users, 'pickup_creator')
  const verifier = alias(users, 'pickup_verifier')
  return client
    .select({
      auth: pickupAuthorizations,
      studentFirst: students.firstName,
      studentLast: students.lastName,
      admissionNumber: students.admissionNumber,
      createdByName: creator.name,
      verifiedByName: verifier.name,
    })
    .from(pickupAuthorizations)
    .innerJoin(students, eq(pickupAuthorizations.studentId, students.id))
    .leftJoin(creator, eq(pickupAuthorizations.createdById, creator.id))
    .leftJoin(verifier, eq(pickupAuthorizations.verifiedById, verifier.id))
}

function mapPickup(row: {
  auth: typeof pickupAuthorizations.$inferSelect
  studentFirst: string
  studentLast: string
  admissionNumber: string
  createdByName: string | null
  verifiedByName: string | null
}): PickupAuthorizationItem {
  return toJsonModel<PickupAuthorizationItem>({
    ...row.auth,
    studentName: `${row.studentFirst} ${row.studentLast}`,
    admissionNumber: row.admissionNumber,
    createdByName: row.createdByName ?? null,
    verifiedByName: row.verifiedByName ?? null,
  })
}

export async function listPickupAuthorizations(
  query: PickupAuthorizationListQuery,
  actor: ActorProfile,
): Promise<Paginated<PickupAuthorizationItem>> {
  const client = await db()
  if (!actor.isStaff && actor.children.length === 0) {
    return emptyPage(query.page, query.perPage)
  }
  const filter = and(
    query.status ? eq(pickupAuthorizations.status, query.status) : undefined,
    query.studentId
      ? eq(pickupAuthorizations.studentId, query.studentId)
      : undefined,
    !actor.isStaff
      ? inArray(pickupAuthorizations.studentId, actor.children)
      : undefined,
    query.search
      ? or(
          like(pickupAuthorizations.name, `%${query.search}%`),
          like(pickupAuthorizations.relationship, `%${query.search}%`),
        )
      : undefined,
  )
  const totalRows = await client
    .select({ n: countExpr() })
    .from(pickupAuthorizations)
    .where(filter)
  const total = Number(totalRows[0]?.n) || 0
  const rows = await pickupSelect(client)
    .where(filter)
    .orderBy(desc(pickupAuthorizations.createdAt))
    .limit(query.perPage)
    .offset((query.page - 1) * query.perPage)
  return {
    data: rows.map(mapPickup),
    meta: {
      currentPage: query.page,
      perPage: query.perPage,
      total,
      lastPage: Math.max(1, Math.ceil(total / query.perPage)),
    },
  }
}

export async function createPickupAuthorization(
  input: PickupAuthorizationCreate,
  actor: ActorProfile,
): Promise<PickupAuthorizationItem> {
  const client = await db()
  if (!actor.isStaff && !actor.children.includes(input.studentId)) {
    throw smsForbidden('You can only add pick-up persons for your own child.')
  }
  const [student] = await client
    .select({ id: students.id })
    .from(students)
    .where(eq(students.id, input.studentId))
    .limit(1)
  if (!student) throw smsFieldError('studentId', 'Student not found.')
  const [created] = await client
    .insert(pickupAuthorizations)
    .values({
      studentId: input.studentId,
      name: input.name,
      relationship: input.relationship,
      phone: input.phone || null,
      photoObjectKey: input.photoObjectKey ?? null,
      idDocumentObjectKey: input.idDocumentObjectKey ?? null,
      status: 'pending',
      isOneTime: input.isOneTime ?? false,
      accessCode: input.accessCode ?? generatePickupCode(),
      validFrom: input.validFrom ?? null,
      validUntil: input.validUntil ?? null,
      createdById: actor.userId,
      notes: input.notes ?? null,
    })
    .returning({ id: pickupAuthorizations.id })
  if (!created) {
    throw smsFieldError('form', 'Pick-up authorisation could not be saved.')
  }
  return getPickupAuthorization(created.id)
}

async function getPickupAuthorization(
  id: string,
): Promise<PickupAuthorizationItem> {
  const client = await db()
  const [row] = await pickupSelect(client)
    .where(eq(pickupAuthorizations.id, id))
    .limit(1)
  if (!row) throw smsNotFound('Pick-up authorisation not found.')
  return mapPickup(row)
}

export async function updatePickupAuthorization(
  id: string,
  input: PickupAuthorizationUpdate,
  actor: ActorProfile,
): Promise<PickupAuthorizationItem> {
  const client = await db()
  const [existing] = await client
    .select()
    .from(pickupAuthorizations)
    .where(eq(pickupAuthorizations.id, id))
    .limit(1)
  if (!existing) throw smsNotFound('Pick-up authorisation not found.')
  if (
    !actor.isStaff &&
    (!actor.children.includes(existing.studentId) ||
      existing.createdById !== actor.userId)
  ) {
    throw smsForbidden()
  }
  const values: Record<string, unknown> = {}
  const fields = [
    'name',
    'relationship',
    'phone',
    'isOneTime',
    'accessCode',
    'validFrom',
    'validUntil',
    'notes',
  ] as const
  for (const field of fields) {
    if (input[field] !== undefined) values[field] = input[field]
  }
  if (!actor.isStaff) {
    // A parent edit returns the record to review.
    values.status = 'pending'
    values.verifiedById = null
    values.verifiedAt = null
  }
  values.updatedAt = new Date().toISOString()
  await client
    .update(pickupAuthorizations)
    .set(values)
    .where(eq(pickupAuthorizations.id, id))
  return getPickupAuthorization(id)
}

/** Attaches an uploaded photo to a pick-up authorisation. */
export async function setPickupPhoto(
  id: string,
  objectKey: string,
  actor: ActorProfile,
): Promise<PickupAuthorizationItem> {
  const client = await db()
  const [existing] = await client
    .select()
    .from(pickupAuthorizations)
    .where(eq(pickupAuthorizations.id, id))
    .limit(1)
  if (!existing) throw smsNotFound('Pick-up authorisation not found.')
  if (
    !actor.isStaff &&
    (existing.createdById !== actor.userId ||
      !actor.children.includes(existing.studentId))
  ) {
    throw smsForbidden()
  }
  await client
    .update(pickupAuthorizations)
    .set({ photoObjectKey: objectKey, updatedAt: new Date().toISOString() })
    .where(eq(pickupAuthorizations.id, id))
  return getPickupAuthorization(id)
}

export async function reviewPickupAuthorization(
  id: string,
  review: PickupAuthorizationReview,
  actor: ActorProfile,
): Promise<PickupAuthorizationItem> {
  const client = await db()
  const [existing] = await client
    .select({ id: pickupAuthorizations.id })
    .from(pickupAuthorizations)
    .where(eq(pickupAuthorizations.id, id))
    .limit(1)
  if (!existing) throw smsNotFound('Pick-up authorisation not found.')
  await client
    .update(pickupAuthorizations)
    .set({
      status: review.status,
      verifiedById: actor.userId,
      verifiedAt: new Date().toISOString(),
      notes: review.notes ?? undefined,
      updatedAt: new Date().toISOString(),
    })
    .where(eq(pickupAuthorizations.id, id))
  return getPickupAuthorization(id)
}

/** Guard verifies a pick-up PIN/code (or scanned QR token). */
export async function verifyPickupCode(
  code: string,
): Promise<PickupAuthorizationItem> {
  const client = await db()
  const trimmed = code.trim()
  const [row] = await pickupSelect(client)
    .where(
      or(
        eq(pickupAuthorizations.accessCode, trimmed),
        eq(pickupAuthorizations.qrToken, trimmed),
      ),
    )
    .limit(1)
  if (!row) {
    throw smsNotFound('No pick-up authorisation matches this code.')
  }
  if (row.auth.status !== 'approved') {
    throw smsForbidden('This pick-up person is not approved.')
  }
  const now = new Date().toISOString()
  if (row.auth.qrToken === trimmed) {
    if (!row.auth.qrTokenExpiresAt || now > row.auth.qrTokenExpiresAt) {
      throw smsForbidden('This QR code has expired.')
    }
  }
  if (row.auth.validFrom && now < row.auth.validFrom) {
    throw smsForbidden('This authorisation is not yet valid.')
  }
  if (row.auth.validUntil && now > row.auth.validUntil) {
    throw smsForbidden('This authorisation has expired.')
  }
  return mapPickup(row)
}

/**
 * Issues (or rotates) the scannable QR credential for one approved
 * pick-up person. The token is opaque and independent of the short PIN,
 * so a screenshot can be revoked by re-issuing without changing the PIN.
 */
export async function issuePickupQr(
  id: string,
  input: PickupQrIssue,
  actor: ActorProfile,
): Promise<PickupQrCredential> {
  const client = await db()
  const [row] = await pickupSelect(client)
    .where(eq(pickupAuthorizations.id, id))
    .limit(1)
  if (!row) throw smsNotFound('Pick-up authorisation not found.')
  if (row.auth.status !== 'approved') {
    throw smsConflict('Approve this pick-up person before issuing a QR code.')
  }
  if (
    !actor.isStaff &&
    (row.auth.createdById !== actor.userId ||
      !actor.children.includes(row.auth.studentId))
  ) {
    throw smsForbidden()
  }

  const now = Date.now()
  const fallback = new Date(
    now + (input.expiresInMinutes ?? 60 * 24 * 30) * 60_000,
  ).toISOString()
  const requested = row.auth.validUntil
    ? new Date(
        Math.min(
          now + (input.expiresInMinutes ?? 60 * 24 * 30) * 60_000,
          Date.parse(row.auth.validUntil),
        ),
      ).toISOString()
    : fallback
  const expiresAt = requested
  const token = `${crypto.randomUUID()}${crypto.randomUUID()}`.replace(/-/g, '')

  await client
    .update(pickupAuthorizations)
    .set({
      qrToken: token,
      qrTokenExpiresAt: expiresAt,
      updatedAt: new Date(now).toISOString(),
    })
    .where(eq(pickupAuthorizations.id, id))

  const qrDataUrl = await QRCode.toDataURL(token, {
    margin: 1,
    width: 320,
    errorCorrectionLevel: 'M',
  })

  return {
    authorizationId: row.auth.id,
    studentName: `${row.studentFirst} ${row.studentLast}`,
    personName: row.auth.name,
    token,
    qrDataUrl,
    expiresAt,
  }
}

/** Object key for a pick-up photo, scoped to the caller. */
export async function getPickupPhotoKey(
  id: string,
  actor: ActorProfile,
): Promise<string> {
  const client = await db()
  const [row] = await client
    .select()
    .from(pickupAuthorizations)
    .where(eq(pickupAuthorizations.id, id))
    .limit(1)
  if (!row) throw smsNotFound('Pick-up authorisation not found.')
  if (
    !actor.isStaff &&
    (row.createdById !== actor.userId || !actor.children.includes(row.studentId))
  ) {
    throw smsForbidden()
  }
  if (!row.photoObjectKey) throw smsNotFound('No photo on file.')
  return row.photoObjectKey
}

/** Object key for an incident photo, scoped to reporter/managers. */
export async function getIncidentPhotoKey(
  id: string,
  actor: ActorProfile,
): Promise<string> {
  const client = await db()
  const [row] = await client
    .select()
    .from(incidentReports)
    .where(eq(incidentReports.id, id))
    .limit(1)
  if (!row) throw smsNotFound('Incident not found.')
  if (!actor.isStaff && row.reportedById !== actor.userId) {
    throw smsForbidden()
  }
  if (!row.photoObjectKey) throw smsNotFound('No photo on file.')
  return row.photoObjectKey
}

// ---------------------------------------------------------------------------
// Visitors
// ---------------------------------------------------------------------------

function visitorSelect(client: SmsDb) {
  const recorder = alias(users, 'visitor_recorder')
  return client
    .select({ log: visitorLogs, recordedByName: recorder.name })
    .from(visitorLogs)
    .leftJoin(recorder, eq(visitorLogs.recordedById, recorder.id))
}

function mapVisitor(row: {
  log: typeof visitorLogs.$inferSelect
  recordedByName: string | null
}): VisitorLogItem {
  return toJsonModel<VisitorLogItem>({
    ...row.log,
    recordedByName: row.recordedByName ?? null,
  })
}

export async function listVisitors(
  query: VisitorListQuery,
): Promise<Paginated<VisitorLogItem>> {
  const client = await db()
  const filter = and(
    query.status ? eq(visitorLogs.status, query.status) : undefined,
    query.date ? dateLike(visitorLogs.checkInAt, query.date) : undefined,
    query.search
      ? or(
          like(visitorLogs.visitorName, `%${query.search}%`),
          like(visitorLogs.organization, `%${query.search}%`),
          like(visitorLogs.purpose, `%${query.search}%`),
        )
      : undefined,
  )
  const totalRows = await client
    .select({ n: countExpr() })
    .from(visitorLogs)
    .where(filter)
  const total = Number(totalRows[0]?.n) || 0
  const rows = await visitorSelect(client)
    .where(filter)
    .orderBy(desc(visitorLogs.checkInAt))
    .limit(query.perPage)
    .offset((query.page - 1) * query.perPage)
  return {
    data: rows.map(mapVisitor),
    meta: {
      currentPage: query.page,
      perPage: query.perPage,
      total,
      lastPage: Math.max(1, Math.ceil(total / query.perPage)),
    },
  }
}

export async function createVisitor(
  input: VisitorCreate,
  actor: ActorProfile,
): Promise<VisitorLogItem> {
  const client = await db()
  const [created] = await client
    .insert(visitorLogs)
    .values({
      visitorName: input.visitorName,
      phone: input.phone || null,
      organization: input.organization ?? null,
      purpose: input.purpose,
      hostName: input.hostName ?? null,
      badgeNumber: input.badgeNumber ?? null,
      photoObjectKey: input.photoObjectKey ?? null,
      status: 'on_site',
      checkInAt: input.checkInAt ?? new Date().toISOString(),
      recordedById: actor.userId,
      notes: input.notes ?? null,
    })
    .returning({ id: visitorLogs.id })
  if (!created) throw smsFieldError('form', 'Visitor could not be saved.')
  const [row] = await visitorSelect(client)
    .where(eq(visitorLogs.id, created.id))
    .limit(1)
  return mapVisitor(row!)
}

export async function checkOutVisitor(
  id: string,
  actor: ActorProfile,
): Promise<VisitorLogItem> {
  const client = await db()
  const [existing] = await client
    .select({ id: visitorLogs.id, status: visitorLogs.status })
    .from(visitorLogs)
    .where(eq(visitorLogs.id, id))
    .limit(1)
  if (!existing) throw smsNotFound('Visitor not found.')
  if (existing.status === 'departed') {
    throw smsConflict('This visitor has already checked out.')
  }
  await client
    .update(visitorLogs)
    .set({
      status: 'departed',
      checkOutAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    })
    .where(eq(visitorLogs.id, id))
  const [row] = await visitorSelect(client)
    .where(eq(visitorLogs.id, id))
    .limit(1)
  return mapVisitor(row!)
}

// ---------------------------------------------------------------------------
// Incidents
// ---------------------------------------------------------------------------

function incidentSelect(client: SmsDb) {
  return client
    .select({
      report: incidentReports,
      studentFirst: students.firstName,
      studentLast: students.lastName,
      reportedByName: users.name,
    })
    .from(incidentReports)
    .leftJoin(students, eq(incidentReports.studentId, students.id))
    .leftJoin(users, eq(incidentReports.reportedById, users.id))
}

function mapIncident(row: {
  report: typeof incidentReports.$inferSelect
  studentFirst: string | null
  studentLast: string | null
  reportedByName: string | null
}): IncidentReportItem {
  const studentName =
    row.studentFirst || row.studentLast
      ? [row.studentFirst, row.studentLast].filter(Boolean).join(' ')
      : null
  return toJsonModel<IncidentReportItem>({
    ...row.report,
    studentName,
    reportedByName: row.reportedByName ?? null,
  })
}

export async function listIncidents(
  query: IncidentListQuery,
  actor: ActorProfile,
): Promise<Paginated<IncidentReportItem>> {
  const client = await db()
  const filter = and(
    query.status ? eq(incidentReports.status, query.status) : undefined,
    query.severity ? eq(incidentReports.severity, query.severity) : undefined,
    query.date ? dateLike(incidentReports.occurredAt, query.date) : undefined,
    !actor.isStaff
      ? eq(incidentReports.reportedById, actor.userId)
      : undefined,
    query.search
      ? or(
          like(incidentReports.title, `%${query.search}%`),
          like(incidentReports.description, `%${query.search}%`),
        )
      : undefined,
  )
  const totalRows = await client
    .select({ n: countExpr() })
    .from(incidentReports)
    .where(filter)
  const total = Number(totalRows[0]?.n) || 0
  const rows = await incidentSelect(client)
    .where(filter)
    .orderBy(desc(incidentReports.occurredAt))
    .limit(query.perPage)
    .offset((query.page - 1) * query.perPage)
  return {
    data: rows.map(mapIncident),
    meta: {
      currentPage: query.page,
      perPage: query.perPage,
      total,
      lastPage: Math.max(1, Math.ceil(total / query.perPage)),
    },
  }
}

export async function createIncident(
  input: IncidentCreate,
  actor: ActorProfile,
): Promise<IncidentReportItem> {
  const client = await db()
  const [created] = await client
    .insert(incidentReports)
    .values({
      title: input.title,
      description: input.description,
      severity: input.severity,
      occurredAt: input.occurredAt ?? new Date().toISOString(),
      location: input.location ?? null,
      studentId: input.studentId ?? null,
      staffProfileId: input.staffProfileId ?? null,
      photoObjectKey: input.photoObjectKey ?? null,
      reportedById: actor.userId,
      escalated: input.escalated ?? false,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    })
    .returning({ id: incidentReports.id })
  if (!created) throw smsFieldError('form', 'Incident could not be saved.')
  if (input.escalated) {
    await notifyIncidentEscalation(client, created.id, input.title, input.severity)
  }
  return getIncident(created.id)
}

/**
 * Escalated incidents must reach someone who can act: every account
 * holding `security.incidents.manage` receives an in-app notification.
 */
async function notifyIncidentEscalation(
  client: SmsDb,
  incidentId: string,
  title: string,
  severity: string,
): Promise<void> {
  const rows = await client
    .select({ id: users.id })
    .from(userRoles)
    .innerJoin(rolePermissions, eq(rolePermissions.roleId, userRoles.roleId))
    .innerJoin(
      permissions,
      eq(permissions.id, rolePermissions.permissionId),
    )
    .innerJoin(users, eq(users.id, userRoles.userId))
    .where(
      and(
        eq(permissions.slug, 'security.incidents.manage'),
        eq(users.isActive, true),
      ),
    )
  const recipientIds = [...new Set(rows.map((r) => r.id))]
  if (recipientIds.length === 0) return
  await client.insert(notifications).values(
    recipientIds.map((userId) => ({
      userId,
      type: 'security.incident.escalated',
      title: `Escalated incident: ${severity}`,
      body: title,
      link: `/security?incident=${incidentId}`,
    })),
  )
}

async function getIncident(id: string): Promise<IncidentReportItem> {
  const client = await db()
  const [row] = await incidentSelect(client)
    .where(eq(incidentReports.id, id))
    .limit(1)
  if (!row) throw smsNotFound('Incident not found.')
  return mapIncident(row)
}

/** Attaches an uploaded photo to an incident report. */
export async function setIncidentPhoto(
  id: string,
  objectKey: string,
  actor: ActorProfile,
): Promise<IncidentReportItem> {
  const client = await db()
  const [existing] = await client
    .select()
    .from(incidentReports)
    .where(eq(incidentReports.id, id))
    .limit(1)
  if (!existing) throw smsNotFound('Incident not found.')
  if (!actor.isStaff && existing.reportedById !== actor.userId) {
    throw smsForbidden()
  }
  await client
    .update(incidentReports)
    .set({ photoObjectKey: objectKey, updatedAt: new Date().toISOString() })
    .where(eq(incidentReports.id, id))
  return getIncident(id)
}

export async function updateIncident(
  id: string,
  input: IncidentUpdate,
): Promise<IncidentReportItem> {
  const client = await db()
  const [existing] = await client
    .select({ id: incidentReports.id })
    .from(incidentReports)
    .where(eq(incidentReports.id, id))
    .limit(1)
  if (!existing) throw smsNotFound('Incident not found.')
  const values: Record<string, unknown> = {}
  if (input.title !== undefined) values.title = input.title
  if (input.description !== undefined) values.description = input.description
  if (input.severity !== undefined) values.severity = input.severity
  if (input.status !== undefined) {
    values.status = input.status
    if (input.status === 'resolved') values.resolvedAt = new Date().toISOString()
  }
  if (input.location !== undefined) values.location = input.location
  if (input.escalated !== undefined) values.escalated = input.escalated
  if (input.resolutionNotes !== undefined) {
    values.resolutionNotes = input.resolutionNotes
  }
  values.updatedAt = new Date().toISOString()
  await client
    .update(incidentReports)
    .set(values)
    .where(eq(incidentReports.id, id))
  return getIncident(id)
}

// ---------------------------------------------------------------------------
// Emergency alerts
// ---------------------------------------------------------------------------

async function attachHeadcounts(
  alerts: Array<typeof emergencyAlerts.$inferSelect>,
  startedByName: Map<string, string | null>,
  resolvedByName: Map<string, string | null>,
): Promise<EmergencyAlertItem[]> {
  if (alerts.length === 0) return []
  const client = await db()
  const ids = alerts.map((a) => a.id)
  const rows = await client
    .select({ headcount: emergencyHeadcounts, className: classes.name })
    .from(emergencyHeadcounts)
    .leftJoin(classes, eq(emergencyHeadcounts.classId, classes.id))
    .where(inArray(emergencyHeadcounts.emergencyAlertId, ids))
  const byAlert = new Map<string, EmergencyAlertItem['headcounts']>()
  for (const row of rows) {
    const list = byAlert.get(row.headcount.emergencyAlertId) ?? []
    list.push(
      toJsonModel<EmergencyHeadcount>({
        ...row.headcount,
        className: row.className ?? null,
      }),
    )
    byAlert.set(row.headcount.emergencyAlertId, list)
  }
  return alerts.map((alert) =>
    toJsonModel<EmergencyAlertItem>({
      ...alert,
      startedByName: startedByName.get(alert.id) ?? null,
      resolvedByName: resolvedByName.get(alert.id) ?? null,
      headcounts: byAlert.get(alert.id) ?? [],
    }),
  )
}

async function userNamesFor(ids: Array<string | null>): Promise<Map<string, string | null>> {
  const unique = [...new Set(ids.filter((id): id is string => !!id))]
  if (unique.length === 0) return new Map()
  const client = await db()
  const rows = await client
    .select({ id: users.id, name: users.name })
    .from(users)
    .where(inArray(users.id, unique))
  return new Map(rows.map((r) => [r.id, r.name]))
}

export async function listEmergencyAlerts(
  query: EmergencyListQuery,
): Promise<Paginated<EmergencyAlertItem>> {
  const client = await db()
  const filter = query.status
    ? eq(emergencyAlerts.status, query.status)
    : undefined
  const totalRows = await client
    .select({ n: countExpr() })
    .from(emergencyAlerts)
    .where(filter)
  const total = Number(totalRows[0]?.n) || 0
  const alerts = await client
    .select()
    .from(emergencyAlerts)
    .where(filter)
    .orderBy(desc(emergencyAlerts.startedAt))
    .limit(query.perPage)
    .offset((query.page - 1) * query.perPage)
  const startedNames = await userNamesFor(alerts.map((a) => a.startedById))
  const resolvedNames = await userNamesFor(alerts.map((a) => a.resolvedById))
  const data = await attachHeadcounts(alerts, startedNames, resolvedNames)
  return {
    data,
    meta: {
      currentPage: query.page,
      perPage: query.perPage,
      total,
      lastPage: Math.max(1, Math.ceil(total / query.perPage)),
    },
  }
}

export async function createEmergency(
  input: EmergencyCreate,
  actor: ActorProfile,
): Promise<EmergencyAlertItem> {
  const client = await db()
  const [active] = await client
    .select({ id: emergencyAlerts.id })
    .from(emergencyAlerts)
    .where(eq(emergencyAlerts.status, 'active'))
    .limit(1)
  if (active) {
    throw smsConflict('An emergency is already active. Resolve it first.')
  }
  const [created] = await client
    .insert(emergencyAlerts)
    .values({
      type: input.type,
      message: input.message,
      status: 'active',
      startedById: actor.userId,
      startedAt: new Date().toISOString(),
    })
    .returning({ id: emergencyAlerts.id })
  if (!created) throw smsFieldError('form', 'Emergency could not be started.')
  const [alert] = await listEmergencyAlerts({ page: 1, perPage: 1, order: 'desc', status: 'active' })
    .then((r) => r.data.filter((a) => a.id === created.id))
  if (!alert) throw smsNotFound('Emergency not found.')
  return alert
}

export async function resolveEmergency(
  id: string,
  actor: ActorProfile,
): Promise<EmergencyAlertItem> {
  const client = await db()
  const [existing] = await client
    .select({ id: emergencyAlerts.id, status: emergencyAlerts.status })
    .from(emergencyAlerts)
    .where(eq(emergencyAlerts.id, id))
    .limit(1)
  if (!existing) throw smsNotFound('Emergency not found.')
  if (existing.status === 'resolved') {
    throw smsConflict('This emergency is already resolved.')
  }
  await client
    .update(emergencyAlerts)
    .set({
      status: 'resolved',
      resolvedById: actor.userId,
      resolvedAt: new Date().toISOString(),
    })
    .where(eq(emergencyAlerts.id, id))
  const [alert] = await listEmergencyAlerts({ page: 1, perPage: 1, order: 'desc' }).then(
    (r) => r.data.filter((a) => a.id === id),
  )
  if (!alert) throw smsNotFound('Emergency not found.')
  return alert
}

export async function upsertHeadcount(
  alertId: string,
  input: EmergencyHeadcountInput,
  actor: ActorProfile,
): Promise<EmergencyAlertItem> {
  const client = await db()
  const [alert] = await client
    .select({ id: emergencyAlerts.id, status: emergencyAlerts.status })
    .from(emergencyAlerts)
    .where(eq(emergencyAlerts.id, alertId))
    .limit(1)
  if (!alert) throw smsNotFound('Emergency not found.')
  if (alert.status !== 'active') {
    throw smsConflict('This emergency is already resolved.')
  }
  if (actor.teacherId) {
    const [assignment] = await client
      .select({ id: teacherClassAssignments.id })
      .from(teacherClassAssignments)
      .where(
        and(
          eq(teacherClassAssignments.teacherId, actor.teacherId),
          eq(teacherClassAssignments.classId, input.classId),
        ),
      )
      .limit(1)
    if (!assignment) {
      throw smsForbidden('You can only confirm head-counts for your classes.')
    }
  }
  const existing = await client
    .select({ id: emergencyHeadcounts.id })
    .from(emergencyHeadcounts)
    .where(
      and(
        eq(emergencyHeadcounts.emergencyAlertId, alertId),
        eq(emergencyHeadcounts.classId, input.classId),
      ),
    )
    .limit(1)
  if (existing[0]) {
    await client
      .update(emergencyHeadcounts)
      .set({
        expectedCount: input.expectedCount,
        presentCount: input.presentCount,
        notes: input.notes ?? null,
        teacherId: actor.teacherId,
        confirmedAt: new Date().toISOString(),
      })
      .where(eq(emergencyHeadcounts.id, existing[0].id))
  } else {
    await client.insert(emergencyHeadcounts).values({
      emergencyAlertId: alertId,
      classId: input.classId,
      teacherId: actor.teacherId,
      expectedCount: input.expectedCount,
      presentCount: input.presentCount,
      notes: input.notes ?? null,
      confirmedAt: new Date().toISOString(),
    })
  }
  const [updated] = await listEmergencyAlerts({
    page: 1,
    perPage: 1,
    order: 'desc',
  }).then((r) => r.data.filter((a) => a.id === alertId))
  if (!updated) throw smsNotFound('Emergency not found.')
  return updated
}

// ---------------------------------------------------------------------------
// Live campus presence + security overview
// ---------------------------------------------------------------------------

/**
 * Gate log versus classroom attendance (§6.3 / §19.5). Returns the
 * three safety signals: on campus but marked absent, in class but never
 * scanned, and scanned but no class has marked attendance yet.
 */
export async function getAttendanceGateCrossCheck(
  date: string = todayIso(),
): Promise<AttendanceGateCrossCheck> {
  const client = await db()
  const [attendanceRows, gateRows] = await Promise.all([
    client
      .select({
        studentId: attendanceRecords.studentId,
        firstName: students.firstName,
        lastName: students.lastName,
        admissionNumber: students.admissionNumber,
        className: classes.name,
        status: attendanceRecords.status,
      })
      .from(attendanceRecords)
      .innerJoin(
        attendanceSessions,
        eq(attendanceRecords.attendanceSessionId, attendanceSessions.id),
      )
      .innerJoin(students, eq(attendanceRecords.studentId, students.id))
      .leftJoin(classes, eq(students.currentClassId, classes.id))
      .where(eq(attendanceSessions.date, date)),
    client
      .select({
        studentId: studentGateLogs.studentId,
        firstName: students.firstName,
        lastName: students.lastName,
        admissionNumber: students.admissionNumber,
        className: classes.name,
      })
      .from(studentGateLogs)
      .innerJoin(students, eq(studentGateLogs.studentId, students.id))
      .leftJoin(classes, eq(students.currentClassId, classes.id))
      .where(
        and(
          dateLike(studentGateLogs.occurredAt, date),
          eq(studentGateLogs.direction, 'in'),
        ),
      ),
  ])

  const info = new Map<
    string,
    { name: string; admissionNumber: string; className: string | null }
  >()
  const statuses = new Map<string, Set<string>>()
  for (const row of attendanceRows) {
    info.set(row.studentId, {
      name: `${row.firstName} ${row.lastName}`,
      admissionNumber: row.admissionNumber,
      className: row.className ?? null,
    })
    const set = statuses.get(row.studentId) ?? new Set<string>()
    set.add(row.status)
    statuses.set(row.studentId, set)
  }
  const scanned = new Set<string>()
  for (const row of gateRows) {
    scanned.add(row.studentId)
    if (!info.has(row.studentId)) {
      info.set(row.studentId, {
        name: `${row.firstName} ${row.lastName}`,
        admissionNumber: row.admissionNumber,
        className: row.className ?? null,
      })
    }
  }

  const onCampusNotInClass: AttendanceCrossCheckRow[] = []
  const inClassNotScanned: AttendanceCrossCheckRow[] = []
  const scannedNoAttendance: AttendanceCrossCheckRow[] = []

  for (const [studentId, meta] of info) {
    const set = statuses.get(studentId)
    const scannedIn = scanned.has(studentId)
    const hasAbsent = set?.has('absent') ?? false
    const hasPresent = !!set && (set.has('present') || set.has('late'))
    const attendanceStatus: AttendanceCrossCheckRow['attendanceStatus'] = hasAbsent
      ? 'absent'
      : set?.has('late')
        ? 'late'
        : set?.has('present')
          ? 'present'
          : set?.has('excused')
            ? 'excused'
            : null
    const row: AttendanceCrossCheckRow = {
      studentId,
      studentName: meta.name,
      admissionNumber: meta.admissionNumber,
      className: meta.className,
      attendanceStatus,
      scannedIn,
    }
    if (scannedIn && hasAbsent) onCampusNotInClass.push(row)
    if (hasPresent && !scannedIn) inClassNotScanned.push(row)
    if (scannedIn && (!set || set.size === 0)) scannedNoAttendance.push(row)
  }

  const byName = (
    a: AttendanceCrossCheckRow,
    b: AttendanceCrossCheckRow,
  ) => a.studentName.localeCompare(b.studentName)
  return {
    date,
    studentsScannedIn: scanned.size,
    attendanceRecords: attendanceRows.length,
    onCampusNotInClass: onCampusNotInClass.sort(byName),
    inClassNotScanned: inClassNotScanned.sort(byName),
    scannedNoAttendance: scannedNoAttendance.sort(byName),
  }
}

export async function getCampusPresence(): Promise<CampusPresence> {
  const client = await db()
  const today = todayIso()

  const studentRows = await studentLogSelect(client)
    .where(dateLike(studentGateLogs.occurredAt, today))
    .orderBy(asc(studentGateLogs.occurredAt))
  const studentLatest = new Map<string, StudentGateLogListItem>()
  for (const row of studentRows) {
    studentLatest.set(row.log.studentId, mapStudentLog(row))
  }
  const studentsOnCampus: CampusPresencePerson[] = [...studentLatest.values()]
    .filter((s) => s.direction === 'in')
    .map((s) => ({
      id: s.studentId,
      name: s.studentName,
      detail: [s.admissionNumber, s.className].filter(Boolean).join(' · '),
      since: s.occurredAt,
    }))

  const staffRows = await staffLogSelect(client)
    .where(dateLike(staffGateLogs.occurredAt, today))
    .orderBy(asc(staffGateLogs.occurredAt))
  const staffLatest = new Map<string, StaffGateLogListItem>()
  for (const row of staffRows) {
    const item = mapStaffLog(row)
    staffLatest.set(
      `${item.personType}:${item.teacherId ?? item.staffProfileId}`,
      item,
    )
  }
  const staffOnCampus: CampusPresencePerson[] = [...staffLatest.values()]
    .filter((s) => s.direction === 'in')
    .map((s) => ({
      id: s.teacherId ?? s.staffProfileId ?? s.id,
      name: s.personName,
      detail: s.staffNumber,
      since: s.occurredAt,
    }))

  const visitorRows = await client
    .select()
    .from(visitorLogs)
    .where(eq(visitorLogs.status, 'on_site'))
    .orderBy(desc(visitorLogs.checkInAt))
  const visitors: CampusPresencePerson[] = visitorRows.map((v) => ({
    id: v.id,
    name: v.visitorName,
    detail: [v.organization, v.purpose].filter(Boolean).join(' · ') || null,
    since: v.checkInAt,
  }))

  return {
    generatedAt: new Date().toISOString(),
    students: studentsOnCampus,
    staff: staffOnCampus,
    visitors,
    counts: {
      students: studentsOnCampus.length,
      staff: staffOnCampus.length,
      visitors: visitors.length,
      total: studentsOnCampus.length + staffOnCampus.length + visitors.length,
    },
  }
}

export async function getSecurityOverview(): Promise<SecurityOverview> {
  const client = await db()
  const today = todayIso()

  const [staffInRows, visitorRows, incidentRows, pickupRows, activeRows] =
    await Promise.all([
      client
        .select({ log: staffGateLogs })
        .from(staffGateLogs)
        .where(dateLike(staffGateLogs.occurredAt, today)),
      client
        .select({ n: countExpr() })
        .from(visitorLogs)
        .where(eq(visitorLogs.status, 'on_site')),
      client
        .select({ n: countExpr() })
        .from(incidentReports)
        .where(sql`${incidentReports.status} <> 'resolved'`),
      client
        .select({ n: countExpr() })
        .from(pickupAuthorizations)
        .where(eq(pickupAuthorizations.status, 'pending')),
      client
        .select()
        .from(emergencyAlerts)
        .where(eq(emergencyAlerts.status, 'active'))
        .limit(1),
    ])

  // Group each person's day and summarise first-in/last-out.
  const byPerson = new Map<string, Array<{ direction: 'in' | 'out'; occurredAt: string }>>()
  for (const row of staffInRows) {
    const key = `${row.log.personType}:${row.log.teacherId ?? row.log.staffProfileId}`
    const list = byPerson.get(key) ?? []
    list.push({ direction: row.log.direction, occurredAt: row.log.occurredAt })
    byPerson.set(key, list)
  }
  const summaries = [...byPerson.values()].map((logs) => summarizeStaffDay(logs))
  const staffCheckedIn = summaries.filter((s) => !!s.firstIn).length
  const staffLate = summaries.filter((s) => s.late).length
  const staffEarlyDepartures = summaries.filter(
    (s) => s.lastOut && s.earlyDeparture,
  ).length
  const staffHoursWorked =
    Math.round(
      summaries.reduce((sum, s) => sum + s.hoursWorked, 0) * 100,
    ) / 100

  const presence = await getCampusPresence()

  return {
    today,
    staffCheckedIn,
    staffLate,
    staffEarlyDepartures,
    staffHoursWorked,
    studentsOnCampus: presence.counts.students,
    visitorsOnSite: Number(visitorRows[0]?.n) || 0,
    openIncidents: Number(incidentRows[0]?.n) || 0,
    pendingPickupAuthorizations: Number(pickupRows[0]?.n) || 0,
    activeEmergency: activeRows[0]
      ? toJsonModel<SecurityOverview['activeEmergency']>({
          ...activeRows[0],
        })
      : null,
  }
}

function emptyPage<T>(page: number, perPage: number): Paginated<T> {
  return {
    data: [],
    meta: { currentPage: page, perPage, total: 0, lastPage: 1 },
  }
}

/** Class ids a teacher is assigned to (used by tests/head-count scoping). */
export async function teacherClassIds(
  client: SmsDb,
  teacherId: string,
): Promise<string[]> {
  const rows = await client
    .select({ classId: teacherClassAssignments.classId })
    .from(teacherClassAssignments)
    .where(eq(teacherClassAssignments.teacherId, teacherId))
  return [...new Set(rows.map((r) => r.classId))]
}

/** Active enrollment class ids for a student (helper for presence tests). */
export async function studentClassIds(
  client: SmsDb,
  studentId: string,
): Promise<string[]> {
  const rows = await client
    .select({ classId: studentEnrollments.classId })
    .from(studentEnrollments)
    .where(
      and(
        eq(studentEnrollments.studentId, studentId),
        eq(studentEnrollments.status, 'active'),
      ),
    )
  return [...new Set(rows.map((r) => r.classId))]
}

// ---------------------------------------------------------------------------
// Visitor pre-registration (requirements §5.5 / §6.3)
// ---------------------------------------------------------------------------

function preRegistrationSelect(client: SmsDb) {
  const creator = alias(users, 'visitor_pre_reg_creator')
  return client
    .select({ record: visitorPreRegistrations, createdByName: creator.name })
    .from(visitorPreRegistrations)
    .leftJoin(creator, eq(visitorPreRegistrations.createdById, creator.id))
}

function mapPreRegistration(row: {
  record: typeof visitorPreRegistrations.$inferSelect
  createdByName: string | null
}): VisitorPreRegistrationItem {
  return toJsonModel<VisitorPreRegistrationItem>({
    ...row.record,
    createdByName: row.createdByName ?? null,
  })
}

/** Short, human-quotable code shown to the visitor. */
export function generateVisitorReference(): string {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'
  let out = 'VIS-'
  for (let i = 0; i < 6; i++) {
    out += alphabet[Math.floor(Math.random() * alphabet.length)]
  }
  return out
}

export async function listVisitorPreRegistrations(
  query: VisitorPreRegistrationListQuery,
): Promise<Paginated<VisitorPreRegistrationItem>> {
  const client = await db()
  const filter = and(
    query.status ? eq(visitorPreRegistrations.status, query.status) : undefined,
    query.date
      ? dateLike(visitorPreRegistrations.expectedAt, query.date)
      : undefined,
    query.search
      ? or(
          like(visitorPreRegistrations.visitorName, `%${query.search}%`),
          like(visitorPreRegistrations.hostName, `%${query.search}%`),
          like(visitorPreRegistrations.referenceCode, `%${query.search}%`),
        )
      : undefined,
  )
  const totalRows = await client
    .select({ n: countExpr() })
    .from(visitorPreRegistrations)
    .where(filter)
  const total = Number(totalRows[0]?.n) || 0
  const rows = await preRegistrationSelect(client)
    .where(filter)
    .orderBy(desc(visitorPreRegistrations.expectedAt))
    .limit(query.perPage)
    .offset((query.page - 1) * query.perPage)
  return {
    data: rows.map(mapPreRegistration),
    meta: {
      currentPage: query.page,
      perPage: query.perPage,
      total,
      lastPage: Math.max(1, Math.ceil(total / query.perPage)),
    },
  }
}

export async function createVisitorPreRegistration(
  input: VisitorPreRegistrationCreate,
  actor: ActorProfile,
): Promise<VisitorPreRegistrationItem> {
  const client = await db()
  const now = new Date().toISOString()
  const [created] = await client
    .insert(visitorPreRegistrations)
    .values({
      visitorName: input.visitorName,
      phone: input.phone || null,
      organization: input.organization ?? null,
      purpose: input.purpose,
      hostName: input.hostName,
      expectedAt: input.expectedAt,
      expectedUntil: input.expectedUntil ?? null,
      status: 'expected',
      referenceCode: generateVisitorReference(),
      notes: input.notes ?? null,
      createdById: actor.userId,
      createdAt: now,
      updatedAt: now,
    })
    .returning({ id: visitorPreRegistrations.id })
  if (!created) throw smsFieldError('form', 'Visitor could not be pre-registered.')
  const [row] = await preRegistrationSelect(client)
    .where(eq(visitorPreRegistrations.id, created.id))
    .limit(1)
  if (!row) throw smsNotFound('Pre-registration not found.')
  return mapPreRegistration(row)
}

export async function cancelVisitorPreRegistration(
  id: string,
): Promise<VisitorPreRegistrationItem> {
  const client = await db()
  const [existing] = await client
    .select({ id: visitorPreRegistrations.id, status: visitorPreRegistrations.status })
    .from(visitorPreRegistrations)
    .where(eq(visitorPreRegistrations.id, id))
    .limit(1)
  if (!existing) throw smsNotFound('Pre-registration not found.')
  if (existing.status !== 'expected') {
    throw smsConflict('Only an expected visitor can be cancelled.')
  }
  await client
    .update(visitorPreRegistrations)
    .set({ status: 'cancelled', updatedAt: new Date().toISOString() })
    .where(eq(visitorPreRegistrations.id, id))
  const [row] = await preRegistrationSelect(client)
    .where(eq(visitorPreRegistrations.id, id))
    .limit(1)
  if (!row) throw smsNotFound('Pre-registration not found.')
  return mapPreRegistration(row)
}

/**
 * Guard closes the loop: check-in creates the normal visitor log (badge
 * and on-site status) and links it back to the pre-registration so the
 * expected list and the live register never disagree.
 */
export async function checkInVisitorPreRegistration(
  id: string,
  input: VisitorPreRegistrationCheckIn,
  actor: ActorProfile,
): Promise<VisitorPreRegistrationItem> {
  const client = await db()
  const [existing] = await client
    .select()
    .from(visitorPreRegistrations)
    .where(eq(visitorPreRegistrations.id, id))
    .limit(1)
  if (!existing) throw smsNotFound('Pre-registration not found.')
  if (existing.status !== 'expected') {
    throw smsConflict('This visitor is not expected any more.')
  }
  const now = new Date().toISOString()
  const [log] = await client
    .insert(visitorLogs)
    .values({
      visitorName: existing.visitorName,
      phone: existing.phone,
      organization: existing.organization,
      purpose: existing.purpose,
      hostName: existing.hostName,
      badgeNumber: input.badgeNumber ?? null,
      status: 'on_site',
      checkInAt: now,
      recordedById: actor.userId,
      notes: existing.notes,
      createdAt: now,
      updatedAt: now,
    })
    .returning({ id: visitorLogs.id })
  if (!log) throw smsFieldError('form', 'Visitor check-in failed.')
  await client
    .update(visitorPreRegistrations)
    .set({
      status: 'checked_in',
      visitorLogId: log.id,
      updatedAt: now,
    })
    .where(eq(visitorPreRegistrations.id, id))
  const [row] = await preRegistrationSelect(client)
    .where(eq(visitorPreRegistrations.id, id))
    .limit(1)
  if (!row) throw smsNotFound('Pre-registration not found.')
  return mapPreRegistration(row)
}

// ---------------------------------------------------------------------------
// Emergency mass parent notification (requirements §6)
// ---------------------------------------------------------------------------

/**
 * Broadcasts an active emergency to every parent account as an in-app
 * notification. Parents are the audience that must know not to collect
 * children mid-lockdown, so this is deliberately all-parents rather than
 * class-scoped.
 */
export async function notifyParentsOfEmergency(
  alertId: string,
  input: EmergencyNotifyParents,
  actor: ActorProfile,
): Promise<EmergencyParentNotificationResult> {
  const client = await db()
  const [alert] = await client
    .select()
    .from(emergencyAlerts)
    .where(eq(emergencyAlerts.id, alertId))
    .limit(1)
  if (!alert) throw smsNotFound('Emergency not found.')
  if (alert.status !== 'active') {
    throw smsConflict('Only an active emergency can be broadcast.')
  }

  const recipients = await client
    .select({ userId: parents.userId })
    .from(parents)
    .where(and(eq(parents.isActive, true), isNotNull(parents.userId)))
  const userIds = [
    ...new Set(
      recipients
        .map((r) => r.userId)
        .filter((id): id is string => typeof id === 'string' && id.length > 0),
    ),
  ]
  if (userIds.length === 0) {
    return {
      alertId,
      recipients: 0,
      notificationsCreated: 0,
      notifiedAt: new Date().toISOString(),
    }
  }

  const extra = input.message?.trim()
  const body = extra ? `${alert.message}\n\n${extra}` : alert.message
  const notifiedAt = new Date().toISOString()
  await client.insert(notifications).values(
    userIds.map((userId) => ({
      userId,
      type: 'security.emergency',
      title: `Emergency alert: ${alert.type.toUpperCase()}`,
      body,
      link: '/notifications',
    })),
  )

  void actor
  return {
    alertId,
    recipients: userIds.length,
    notificationsCreated: userIds.length,
    notifiedAt,
  }
}
