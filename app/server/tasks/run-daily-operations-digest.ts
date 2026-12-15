/**
 * Scheduled Task: daily operations digest (Student safety & operations).
 *
 * Runs on the shared every-5-minute Cron Trigger but self-gates to once
 * per UTC day after 15:00 via an EDGE_KV marker. It compiles the day's
 * attendance, gate movements, verified collections, incidents and
 * gate-vs-attendance mismatches into one in-app notification for every
 * active admin/super-admin, so the mismatch alert and daily report are
 * delivered together instead of requiring someone to open a report.
 */
import { and, eq, inArray, isNull, like, sql } from 'drizzle-orm'
import {
  attendanceRecords,
  attendanceSessions,
  incidentReports,
  notifications,
  payments,
  roles,
  studentGateLogs,
  userRoles,
  users,
} from '../../database/schema'
import { createWorkerD1Database, type D1Database } from '../utils/db'

interface KvLike {
  get(key: string): Promise<string | null>
  put(
    key: string,
    value: string,
    opts?: { expirationTtl?: number },
  ): Promise<void>
}

interface TaskEnv {
  DB?: D1Database
  EDGE_KV?: KvLike
}

interface TaskContext {
  cloudflare?: { env?: TaskEnv }
}

function countExpr() {
  return sql<number>`cast(count(*) as integer)`
}

export default defineTask({
  meta: {
    name: 'run-daily-operations-digest',
    description:
      'Compiles the daily attendance, gate, collections and incident digest for admins.',
  },
  async run(payload: { context?: TaskContext }) {
    const env = payload.context?.cloudflare?.env
    if (import.meta.dev && !env) {
      return {
        result: 'skipped',
        reason: 'Nuxt dev has no Workers cron bindings; use wrangler dev --test-scheduled.',
      }
    }
    if (!env?.DB || typeof env.DB.prepare !== 'function') {
      throw new Error('The DB (D1) binding is not available.')
    }
    if (!env.EDGE_KV || typeof env.EDGE_KV.get !== 'function') {
      throw new Error('The EDGE_KV binding is not available.')
    }

    const now = new Date()
    if (now.getUTCHours() < 15) {
      return { result: 'skipped', reason: 'Digest runs after 15:00 UTC.' }
    }
    const today = now.toISOString().slice(0, 10)
    const markerKey = `cron:ops-digest:${today}`
    if (await env.EDGE_KV.get(markerKey)) {
      return { result: 'skipped', date: today }
    }

    const { db } = createWorkerD1Database(env.DB)
    const dayLike = `${today}%`

    const attendance = await db
      .select({ status: attendanceRecords.status, n: countExpr() })
      .from(attendanceRecords)
      .innerJoin(
        attendanceSessions,
        eq(attendanceRecords.attendanceSessionId, attendanceSessions.id),
      )
      .where(eq(attendanceSessions.date, today))
      .groupBy(attendanceRecords.status)
    const attendanceByStatus = new Map(
      attendance.map((row) => [row.status, Number(row.n)]),
    )

    const gate = await db
      .select({ direction: studentGateLogs.direction, n: countExpr() })
      .from(studentGateLogs)
      .where(like(studentGateLogs.occurredAt, dayLike))
      .groupBy(studentGateLogs.direction)
    const gateByDirection = new Map(
      gate.map((row) => [row.direction, Number(row.n)]),
    )

    const [collections] = await db
      .select({
        n: countExpr(),
        total: sql<number>`coalesce(sum(${payments.amount}), 0)`,
      })
      .from(payments)
      .where(
        and(
          eq(payments.status, 'verified'),
          like(payments.verifiedAt, dayLike),
        ),
      )

    const [incidents] = await db
      .select({ n: countExpr() })
      .from(incidentReports)
      .where(like(incidentReports.occurredAt, dayLike))

    const gateInStudents = await db
      .selectDistinct({ studentId: studentGateLogs.studentId })
      .from(studentGateLogs)
      .where(
        and(
          eq(studentGateLogs.direction, 'in'),
          like(studentGateLogs.occurredAt, dayLike),
        ),
      )
    const presentStudents = await db
      .selectDistinct({ studentId: attendanceRecords.studentId })
      .from(attendanceRecords)
      .innerJoin(
        attendanceSessions,
        eq(attendanceRecords.attendanceSessionId, attendanceSessions.id),
      )
      .where(
        and(
          eq(attendanceSessions.date, today),
          inArray(attendanceRecords.status, ['present', 'late']),
        ),
      )

    const gateSet = new Set(gateInStudents.map((row) => row.studentId))
    const presentSet = new Set(presentStudents.map((row) => row.studentId))
    const onCampusNotInClass = [...gateSet].filter(
      (studentId) => !presentSet.has(studentId),
    ).length
    const inClassNotOnCampus = [...presentSet].filter(
      (studentId) => !gateSet.has(studentId),
    ).length

    const admins = await db
      .selectDistinct({ userId: users.id })
      .from(users)
      .innerJoin(userRoles, eq(userRoles.userId, users.id))
      .innerJoin(roles, eq(userRoles.roleId, roles.id))
      .where(
        and(
          inArray(roles.slug, ['admin', 'super_admin']),
          eq(users.isActive, true),
          isNull(users.deletedAt),
        ),
      )

    const present =
      (attendanceByStatus.get('present') ?? 0) +
      (attendanceByStatus.get('late') ?? 0)
    const absent = attendanceByStatus.get('absent') ?? 0
    const late = attendanceByStatus.get('late') ?? 0
    const gateIn = gateByDirection.get('in') ?? 0
    const gateOut = gateByDirection.get('out') ?? 0
    const amount = Number(collections?.total ?? 0)
    const body = [
      `Attendance: ${present} present, ${absent} absent, ${late} late.`,
      `Gate: ${gateIn} in, ${gateOut} out.`,
      `Verified collections: ${(amount / 100).toFixed(2)}.`,
      `Incidents: ${Number(incidents?.n ?? 0)}.`,
      `Mismatches: ${onCampusNotInClass} on campus but not in class, ${inClassNotOnCampus} in class without a gate scan.`,
    ].join(' ')

    let notified = 0
    for (const admin of admins) {
      await db.insert(notifications).values({
        userId: admin.userId,
        type: 'daily_operations_digest',
        title: `Daily operations digest — ${today}`,
        body,
        link: '/reports',
      })
      notified += 1
    }

    await env.EDGE_KV.put(markerKey, now.toISOString(), {
      expirationTtl: 60 * 60 * 48,
    })

    return {
      result: 'success',
      date: today,
      present,
      absent,
      late,
      gateIn,
      gateOut,
      collectionsMinor: amount,
      incidents: Number(incidents?.n ?? 0),
      onCampusNotInClass,
      inClassNotOnCampus,
      notified,
    }
  },
})
