/**
 * Owner / proprietor operations dashboard (requirements §3 / §5).
 *
 * The owner previously used general reports; this aggregates the four
 * things an owner actually steers — enrolment, money, staffing and
 * safety — plus academic publication state, in one payload.
 */
import { and, count, eq, gte, inArray, isNull, lte, ne, sql } from 'drizzle-orm'
import {
  admissionApplications,
  classes,
  documents,
  emergencyAlerts,
  exams,
  financeApprovalRequests,
  incidentReports,
  resultPublications,
  staffLeaveRequests,
  staffProfiles,
  studentInvoices,
  students,
  teachers,
} from '../../database/schema'
import type { OwnerDashboard } from '../../shared/types'
import { getSecurityOverview } from './security'
import type { SmsDb } from '../utils/pagination'

async function db(): Promise<SmsDb> {
  return (await import('../utils/db')).db
}

const OPEN_APPLICATION_STATUSES = [
  'applied',
  'documents_submitted',
  'under_review',
  'assessment_scheduled',
  'assessed',
  'accepted',
  'waitlisted',
] as const

const BILLABLE_INVOICE_STATUSES = [
  'issued',
  'partially_paid',
  'paid',
  'overdue',
] as const

export async function getOwnerDashboard(
  now: Date = new Date(),
): Promise<OwnerDashboard> {
  const client = await db()
  const today = now.toISOString().slice(0, 10)
  const nowIso = now.toISOString()
  const warningCutoff = new Date(
    now.getTime() + 30 * 86_400_000,
  ).toISOString()

  const [
    statusRows,
    classRows,
    applicationRows,
    financeRows,
    overdueRows,
    refundRows,
    teacherRows,
    staffRows,
    leaveRows,
    incidentRows,
    documentRows,
    publishedRows,
    moderationRows,
    emergencyRows,
    overview,
  ] = await Promise.all([
    client
      .select({ status: students.status, n: count() })
      .from(students)
      .where(isNull(students.deletedAt))
      .groupBy(students.status),
    client
      .select({ className: classes.name, n: count() })
      .from(students)
      .innerJoin(classes, eq(classes.id, students.currentClassId))
      .where(and(isNull(students.deletedAt), eq(students.status, 'active')))
      .groupBy(classes.name),
    client
      .select({ n: count() })
      .from(admissionApplications)
      .where(inArray(admissionApplications.status, [...OPEN_APPLICATION_STATUSES])),
    client
      .select({
        billed: sql<number>`COALESCE(SUM(${studentInvoices.total}), 0)`,
        collected: sql<number>`COALESCE(SUM(${studentInvoices.amountPaid}), 0)`,
        outstanding: sql<number>`COALESCE(SUM(${studentInvoices.balance}), 0)`,
      })
      .from(studentInvoices)
      .where(inArray(studentInvoices.status, [...BILLABLE_INVOICE_STATUSES])),
    client
      .select({ n: count() })
      .from(studentInvoices)
      .where(
        and(
          inArray(studentInvoices.status, ['issued', 'partially_paid']),
          lte(studentInvoices.dueDate, today),
          ne(studentInvoices.balance, 0),
        ),
      ),
    client
      .select({ n: count() })
      .from(financeApprovalRequests)
      .where(
        and(
          eq(financeApprovalRequests.status, 'pending'),
          eq(financeApprovalRequests.type, 'payment_refund'),
        ),
      ),
    client
      .select({ n: count() })
      .from(teachers)
      .where(and(eq(teachers.isActive, true), isNull(teachers.deletedAt))),
    client
      .select({ n: count() })
      .from(staffProfiles)
      .where(
        and(eq(staffProfiles.isActive, true), isNull(staffProfiles.deletedAt)),
      ),
    client
      .select({ n: count() })
      .from(staffLeaveRequests)
      .where(
        and(
          eq(staffLeaveRequests.status, 'approved'),
          lte(staffLeaveRequests.startDate, today),
          gte(staffLeaveRequests.endDate, today),
        ),
      ),
    client
      .select({ n: count() })
      .from(incidentReports)
      .where(inArray(incidentReports.status, ['open', 'investigating'])),
    client
      .select({ n: count() })
      .from(documents)
      .where(
        and(
          sql`${documents.expiresAt} IS NOT NULL`,
          lte(documents.expiresAt, warningCutoff),
          inArray(documents.status, [
            'draft',
            'submitted',
            'under_review',
            'approved',
            'published',
          ]),
        ),
      ),
    client
      .select({ n: count() })
      .from(resultPublications)
      .where(eq(resultPublications.status, 'published')),
    client
      .select({ n: count() })
      .from(exams)
      .where(eq(exams.moderationStatus, 'submitted')),
    client
      .select({ id: emergencyAlerts.id })
      .from(emergencyAlerts)
      .where(eq(emergencyAlerts.status, 'active'))
      .limit(1),
    getSecurityOverview(),
  ])

  const totalActive = statusRows
    .filter((r) => r.status === 'active' || r.status === 'enrolled')
    .reduce((sum, r) => sum + Number(r.n), 0)

  const finance = financeRows[0]
  return {
    asOf: nowIso,
    enrolment: {
      totalActive,
      byStatus: statusRows.map((r) => ({
        status: r.status,
        count: Number(r.n),
      })),
      byClass: classRows.map((r) => ({
        className: r.className,
        count: Number(r.n),
      })),
      applicationsPending: Number(applicationRows[0]?.n ?? 0),
    },
    finance: {
      billedKobo: Number(finance?.billed ?? 0),
      collectedKobo: Number(finance?.collected ?? 0),
      outstandingKobo: Number(finance?.outstanding ?? 0),
      overdueInvoices: Number(overdueRows[0]?.n ?? 0),
      refundsPendingApproval: Number(refundRows[0]?.n ?? 0),
    },
    staffing: {
      activeTeachers: Number(teacherRows[0]?.n ?? 0),
      activeStaff: Number(staffRows[0]?.n ?? 0),
      checkedInToday: overview.staffCheckedIn,
      lateToday: overview.staffLate,
      onApprovedLeaveToday: Number(leaveRows[0]?.n ?? 0),
    },
    safety: {
      studentsOnCampus: overview.studentsOnCampus,
      openIncidents: Number(incidentRows[0]?.n ?? 0),
      activeEmergency: overview.activeEmergency,
      expiringDocuments: Number(documentRows[0]?.n ?? 0),
    },
    academic: {
      publishedResults: Number(publishedRows[0]?.n ?? 0),
      pendingModeration: Number(moderationRows[0]?.n ?? 0),
    },
  }
}
