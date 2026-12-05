/**
 * GET /api/v1/attendance/report?sessionId&classId&termId?&sectionId?
 *
 * Per-student attendance totals for a class. JSON by default
 * (attendance.view); ?format=csv|xlsx requires attendance.export.
 */
import { defineEventHandler, getQuery } from 'h3'
import { requirePermission } from '~/server/utils/auth/rbac'
import { resolveActorProfile } from '~/server/utils/auth/actor'
import { parseQueryData } from '~/server/utils/validation'
import { attendanceReportQuerySchema } from '~/shared/schemas'
import { attendanceClassReport } from '~/server/services/schedule'
import {
  parseFormat,
  sendCsv,
  sendWorkbook,
  type ExportRow,
} from '~/server/utils/exports'

const HEADERS = [
  'Admission No',
  'Student',
  'Total',
  'Present',
  'Late',
  'Absent',
  'Excused',
  'Attendance Rate (%)',
]

export default defineEventHandler(async (event) => {
  requirePermission(event, 'attendance.view')
  const query = parseQueryData(
    attendanceReportQuerySchema,
    getQuery(event),
  )
  const format = parseFormat(event)
  if (format !== 'json') {
    requirePermission(event, 'attendance.export')
  }

  // `attendance.approve` is admin-only; non-staff callers must teach or
  // be enrolled in the requested class (Phase 12, else 403).
  const actor = await resolveActorProfile(event, 'attendance.approve')
  const data = await attendanceClassReport(query, actor)

  if (format === 'json') {
    return { data }
  }

  const rows: ExportRow[] = data.map((row) => [
    row.admissionNumber,
    row.studentName,
    row.total,
    row.present,
    row.late,
    row.absent,
    row.excused,
    row.attendanceRate,
  ])

  if (format === 'csv') {
    return sendCsv(event, 'class-attendance.csv', HEADERS, rows)
  }
  return sendWorkbook(event, 'class-attendance.xlsx', HEADERS, rows)
})
