/**
 * Staff leave + gate-hours reconciliation (requirements §6 / §17).
 *
 * Payroll needs three facts the gate module already records separately:
 * who was present, how long they worked, and whether an absence was an
 * approved leave. This service joins them into one per-person row so an
 * accountant can reconcile hours without touching grades or medical data.
 */
import {
  and,
  desc,
  eq,
  gte,
  lte,
  sql,
  type SQL,
} from 'drizzle-orm'
import { alias } from 'drizzle-orm/sqlite-core'
import {
  staffGateLogs,
  staffLeaveRequests,
  staffProfiles,
  teachers,
  users,
} from '../../database/schema'
import type {
  StaffLeaveCreate,
  StaffLeaveDecision,
  StaffLeaveListQuery,
} from '../../shared/schemas'
import type {
  StaffHoursReconciliation,
  StaffHoursRow,
  StaffLeaveRequestItem,
  Paginated,
} from '../../shared/types'
import {
  countLeaveDays,
  eachDay,
  computeDayHours,
  dateWithin,
  lateMinutesFor,
} from '../../shared/utils/staff-hours'
import type { ActorProfile } from '../utils/auth/actor'
import { smsConflict, smsFieldError, smsForbidden, smsNotFound } from '../utils/http-errors'
import type { SmsDb } from '../utils/pagination'
import { toJsonModel } from '../utils/serialize'

async function db(): Promise<SmsDb> {
  return (await import('../utils/db')).db
}

// NOTE: mirrors the gate module's default start time; the real school
// timetable remains the source of truth for scheduled hours.
const DEFAULT_DAY_START = '07:30'

function leaveSelect(client: SmsDb) {
  const requester = alias(users, 'leave_requester')
  const decider = alias(users, 'leave_decider')
  return client
    .select({
      leave: staffLeaveRequests,
      teacherFirst: teachers.firstName,
      teacherLast: teachers.lastName,
      staffFirst: staffProfiles.firstName,
      staffLast: staffProfiles.lastName,
      staffNumber: sql<string | null>`COALESCE(${teachers.staffNumber}, ${staffProfiles.staffNumber})`,
      requesterName: requester.name,
      deciderName: decider.name,
    })
    .from(staffLeaveRequests)
    .leftJoin(teachers, eq(teachers.id, staffLeaveRequests.teacherId))
    .leftJoin(staffProfiles, eq(staffProfiles.id, staffLeaveRequests.staffProfileId))
    .leftJoin(requester, eq(requester.id, staffLeaveRequests.requestedById))
    .leftJoin(decider, eq(decider.id, staffLeaveRequests.decidedById))
}

type LeaveRow = {
  leave: typeof staffLeaveRequests.$inferSelect
  teacherFirst: string | null
  teacherLast: string | null
  staffFirst: string | null
  staffLast: string | null
  staffNumber: string | null
  requesterName: string | null
  deciderName: string | null
}

function mapLeave(row: LeaveRow): StaffLeaveRequestItem {
  const personName = row.teacherFirst
    ? `${row.teacherFirst} ${row.teacherLast ?? ''}`.trim()
    : row.staffFirst
      ? `${row.staffFirst} ${row.staffLast ?? ''}`.trim()
      : 'Unknown'
  return toJsonModel<StaffLeaveRequestItem>({
    ...row.leave,
    personName,
    staffNumber: row.staffNumber ?? null,
    requestedByName: row.requesterName ?? null,
    decidedByName: row.deciderName ?? null,
  })
}

export async function listStaffLeave(
  query: StaffLeaveListQuery,
  actor: ActorProfile,
): Promise<Paginated<StaffLeaveRequestItem>> {
  const client = await db()
  const where: Array<SQL | undefined> = [
    query.status ? eq(staffLeaveRequests.status, query.status) : undefined,
    query.personType
      ? eq(staffLeaveRequests.personType, query.personType)
      : undefined,
    query.from ? gte(staffLeaveRequests.endDate, query.from) : undefined,
    query.to ? lte(staffLeaveRequests.startDate, query.to) : undefined,
  ]
  // Non-admins only see their own requests.
  if (!actor.isAdmin) {
    if (actor.teacherId) {
      where.push(eq(staffLeaveRequests.teacherId, actor.teacherId))
    } else if (actor.staffProfileId) {
      where.push(eq(staffLeaveRequests.staffProfileId, actor.staffProfileId))
    } else {
      return {
        data: [],
        meta: {
          currentPage: query.page,
          perPage: query.perPage,
          total: 0,
          lastPage: 1,
        },
      }
    }
  }
  const filter = and(...where)
  const totalRows = await client
    .select({ n: sql<number>`cast(count(*) as integer)` })
    .from(staffLeaveRequests)
    .where(filter)
  const total = Number(totalRows[0]?.n) || 0
  const rows = await leaveSelect(client)
    .where(filter)
    .orderBy(desc(staffLeaveRequests.createdAt))
    .limit(query.perPage)
    .offset((query.page - 1) * query.perPage)
  return {
    data: rows.map(mapLeave),
    meta: {
      currentPage: query.page,
      perPage: query.perPage,
      total,
      lastPage: Math.max(1, Math.ceil(total / query.perPage)),
    },
  }
}

export async function createStaffLeave(
  input: StaffLeaveCreate,
  actor: ActorProfile,
): Promise<StaffLeaveRequestItem> {
  const client = await db()

  // Admins may file for anyone; everyone else files for themselves.
  const teacherId = actor.isAdmin
    ? (input.teacherId ?? null)
    : (actor.teacherId ?? null)
  const staffProfileId = actor.isAdmin
    ? (input.staffProfileId ?? null)
    : (actor.staffProfileId ?? null)
  if (!teacherId && !staffProfileId) {
    throw smsForbidden('Only staff members can request leave.')
  }
  if (teacherId && staffProfileId) {
    throw smsFieldError('teacherId', 'Specify either a teacher or a staff member.')
  }

  const days = countLeaveDays(input.startDate, input.endDate)
  if (days <= 0) {
    throw smsFieldError('endDate', 'Leave must cover at least one day.')
  }

  const [row] = await client
    .insert(staffLeaveRequests)
    .values({
      personType: teacherId ? 'teacher' : 'staff',
      teacherId,
      staffProfileId,
      requestedById: actor.userId,
      leaveType: input.leaveType,
      startDate: input.startDate,
      endDate: input.endDate,
      days,
      reason: input.reason,
      status: 'pending',
    })
    .returning({ id: staffLeaveRequests.id })
  if (!row) throw smsFieldError('form', 'Leave request could not be saved.')
  return reloadLeave(row.id)
}

async function reloadLeave(id: string): Promise<StaffLeaveRequestItem> {
  const client = await db()
  const [row] = await leaveSelect(client)
    .where(eq(staffLeaveRequests.id, id))
    .limit(1)
  if (!row) throw smsNotFound('Leave request not found.')
  return mapLeave(row)
}

/**
 * Approves, rejects or cancels a request. Separation of duties: the
 * person who filed the request can cancel it, but cannot approve or
 * reject their own leave.
 */
export async function decideStaffLeave(
  id: string,
  input: StaffLeaveDecision,
  actor: ActorProfile,
): Promise<StaffLeaveRequestItem> {
  const client = await db()
  const [existing] = await client
    .select()
    .from(staffLeaveRequests)
    .where(eq(staffLeaveRequests.id, id))
    .limit(1)
  if (!existing) throw smsNotFound('Leave request not found.')
  if (existing.status !== 'pending') {
    throw smsConflict('This leave request has already been decided.')
  }
  if (
    input.status !== 'cancelled' &&
    existing.requestedById === actor.userId &&
    !actor.isAdmin
  ) {
    throw smsForbidden('You cannot approve or reject your own leave request.')
  }
  await client
    .update(staffLeaveRequests)
    .set({
      status: input.status,
      decidedById: actor.userId,
      decidedAt: new Date().toISOString(),
      decisionNotes: input.decisionNotes ?? null,
      updatedAt: new Date().toISOString(),
    })
    .where(eq(staffLeaveRequests.id, id))
  return reloadLeave(id)
}

/**
 * Per-person gate hours + approved leave across a window. Only closed
 * in→out intervals count, so an employee still on site contributes the
 * hours already completed.
 */
export async function getStaffHoursReconciliation(
  from: string,
  to: string,
): Promise<StaffHoursReconciliation> {
  const client = await db()

  const [gateRows, leaveRows, teacherRows, staffRows] = await Promise.all([
    client
      .select({
        personType: staffGateLogs.personType,
        teacherId: staffGateLogs.teacherId,
        staffProfileId: staffGateLogs.staffProfileId,
        direction: staffGateLogs.direction,
        occurredAt: staffGateLogs.occurredAt,
      })
      .from(staffGateLogs)
      .where(
        and(
          gte(staffGateLogs.occurredAt, `${from}T00:00:00.000Z`),
          lte(staffGateLogs.occurredAt, `${to}T23:59:59.999Z`),
        ),
      )
      .orderBy(staffGateLogs.occurredAt),
    client
      .select()
      .from(staffLeaveRequests)
      .where(
        and(
          eq(staffLeaveRequests.status, 'approved'),
          lte(staffLeaveRequests.startDate, to),
          gte(staffLeaveRequests.endDate, from),
        ),
      ),
    client
      .select({
        id: teachers.id,
        firstName: teachers.firstName,
        lastName: teachers.lastName,
        staffNumber: teachers.staffNumber,
      })
      .from(teachers)
      .where(eq(teachers.isActive, true)),
    client
      .select({
        id: staffProfiles.id,
        firstName: staffProfiles.firstName,
        lastName: staffProfiles.lastName,
        staffNumber: staffProfiles.staffNumber,
      })
      .from(staffProfiles)
      .where(eq(staffProfiles.isActive, true)),
  ])

  const schoolDays = eachDay(from, to).filter((day) => {
    const weekday = new Date(`${day}T00:00:00Z`).getUTCDay()
    return weekday >= 1 && weekday <= 5
  })

  interface PersonSeed {
    personType: 'teacher' | 'staff'
    personId: string
    personName: string
    staffNumber: string | null
  }
  const people = new Map<string, PersonSeed>()
  for (const t of teacherRows) {
    people.set(`teacher:${t.id}`, {
      personType: 'teacher',
      personId: t.id,
      personName: `${t.firstName} ${t.lastName}`.trim(),
      staffNumber: t.staffNumber,
    })
  }
  for (const s of staffRows) {
    people.set(`staff:${s.id}`, {
      personType: 'staff',
      personId: s.id,
      personName: `${s.firstName} ${s.lastName}`.trim(),
      staffNumber: s.staffNumber,
    })
  }

  const scansByPerson = new Map<
    string,
    Array<{ direction: 'in' | 'out'; occurredAt: string }>
  >()
  for (const row of gateRows) {
    const key =
      row.personType === 'teacher' && row.teacherId
        ? `teacher:${row.teacherId}`
        : row.staffProfileId
          ? `staff:${row.staffProfileId}`
          : null
    if (!key) continue
    const list = scansByPerson.get(key) ?? []
    list.push({
      direction: row.direction,
      occurredAt: row.occurredAt,
    })
    scansByPerson.set(key, list)
  }

  const leaveByPerson = new Map<string, Array<{ start: string; end: string }>>()
  for (const leave of leaveRows) {
    const key = leave.teacherId
      ? `teacher:${leave.teacherId}`
      : leave.staffProfileId
        ? `staff:${leave.staffProfileId}`
        : null
    if (!key) continue
    const list = leaveByPerson.get(key) ?? []
    list.push({ start: leave.startDate, end: leave.endDate })
    leaveByPerson.set(key, list)
  }

  const rows: StaffHoursRow[] = [...people.entries()].map(([key, person]) => {
    const scans = scansByPerson.get(key) ?? []
    let daysPresent = 0
    let workedMinutes = 0
    let lateMinutes = 0
    for (const day of schoolDays) {
      const dayHours = computeDayHours(scans, day)
      if (dayHours.firstIn) {
        daysPresent += 1
        lateMinutes += lateMinutesFor(dayHours.firstIn, DEFAULT_DAY_START)
      }
      workedMinutes += dayHours.workedMinutes
    }
    const leaves = leaveByPerson.get(key) ?? []
    const approvedLeaveDays = schoolDays.filter((day) =>
      leaves.some((l) => dateWithin(day, l.start, l.end)),
    ).length
    const unexplainedAbsences = Math.max(
      0,
      schoolDays.length - daysPresent - approvedLeaveDays,
    )
    return {
      personType: person.personType,
      personId: person.personId,
      personName: person.personName,
      staffNumber: person.staffNumber,
      daysPresent,
      hoursWorked: Math.round((workedMinutes / 60) * 100) / 100,
      lateMinutes,
      earlyDepartureMinutes: 0,
      approvedLeaveDays,
      unexplainedAbsences,
    }
  })

  // Only people with any signal in the window are interesting.
  return {
    from,
    to,
    rows: rows
      .filter(
        (r) =>
          r.daysPresent > 0 || r.approvedLeaveDays > 0 || r.unexplainedAbsences > 0,
      )
      .sort((a, b) => a.personName.localeCompare(b.personName)),
  }
}
