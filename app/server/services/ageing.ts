/**
 * Debtors ageing report (Phase 5, §19).
 *
 * Buckets every open invoice balance by how long it has been due:
 * current, 1–30, 31–60, 61–90 and 90+ days. The bucketing itself is the
 * pure `ageingReport` policy; this module only reads D1.
 */
import { and, asc, eq, inArray, sql, type SQL } from 'drizzle-orm'
import { studentInvoices, students } from '../../database/schema'
import { ageingBucket, ageingReport } from '../../shared/utils/ledger-policy'
import type { AgeingReport } from '../../shared/types'
import type { AgeingQuery } from '../../shared/schemas'
import type { SmsDb } from '../utils/pagination'

async function db(): Promise<SmsDb> {
  return (await import('../utils/db')).db
}

function todayIso(): string {
  return new Date().toISOString().slice(0, 10)
}

export async function debtorsAgeing(
  query: AgeingQuery = {},
): Promise<AgeingReport> {
  const client = await db()
  const where: SQL[] = [
    inArray(studentInvoices.status, ['issued', 'partially_paid']),
    sql`${studentInvoices.balance} > 0`,
  ]
  if (query.sessionId) {
    where.push(eq(studentInvoices.sessionId, query.sessionId))
  }
  if (query.termId) where.push(eq(studentInvoices.termId, query.termId))

  const rows = await client
    .select({
      invoiceId: studentInvoices.id,
      invoiceNumber: studentInvoices.invoiceNumber,
      studentId: studentInvoices.studentId,
      studentName: sql<string>`${students.firstName} || ' ' || ${students.lastName}`,
      dueDate: studentInvoices.dueDate,
      balanceKobo: studentInvoices.balance,
    })
    .from(studentInvoices)
    .innerJoin(students, eq(studentInvoices.studentId, students.id))
    .where(and(...where))
    .orderBy(asc(studentInvoices.dueDate))
    .limit(2000)

  const asOf = query.asOf ?? todayIso()
  const report = ageingReport(
    rows.map((row) => ({
      dueDate: row.dueDate,
      balanceKobo: row.balanceKobo,
    })),
    asOf,
  )

  return {
    asOf,
    buckets: report.buckets,
    totalKobo: report.totalKobo,
    invoiceCount: rows.length,
    rows: rows.map((row) => ({
      invoiceId: row.invoiceId,
      invoiceNumber: row.invoiceNumber,
      studentId: row.studentId,
      studentName: row.studentName,
      dueDate: row.dueDate,
      balanceKobo: row.balanceKobo,
      bucket: ageingBucket(row.dueDate, asOf),
    })),
  }
}
