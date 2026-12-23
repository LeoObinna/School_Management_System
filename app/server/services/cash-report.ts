/**
 * Owner's daily cash report (workflow audit, December 2026, finding 7).
 *
 * For one school day (Lagos time), per staff member: payments they
 * recorded, payments they confirmed, how many of those they had also
 * recorded themselves, and bills they voided. Also the day's totals by
 * method, refunds, and cash still waiting for confirmation. Merging the
 * bursar and accountant roles means one person can handle cash end to
 * end; this is the owner's daily check on that.
 */
import { and, eq, gte, inArray, lt } from 'drizzle-orm'
import { auditLogs, payments, users } from '../../database/schema'
import type { DailyCashPerson, DailyCashReport } from '../../shared/types'

async function db() {
  return (await import('../utils/db')).db
}

/** Lagos is UTC+1 all year (no daylight saving). */
const LAGOS_OFFSET = '+01:00'

export function lagosDayWindow(date: string): { start: string; end: string } {
  const start = new Date(`${date}T00:00:00${LAGOS_OFFSET}`)
  if (Number.isNaN(start.getTime())) throw new Error('Invalid date.')
  const end = new Date(start.getTime() + 24 * 60 * 60 * 1000)
  return { start: start.toISOString(), end: end.toISOString() }
}

export function todayInLagos(now: Date = new Date()): string {
  return new Date(now.getTime() + 60 * 60 * 1000).toISOString().slice(0, 10)
}

export async function dailyCashReport(date: string): Promise<DailyCashReport> {
  const client = await db()
  const { start, end } = lagosDayWindow(date)

  const [recorded, confirmed, refunded, voids, pending] = await Promise.all([
    client
      .select({
        userId: payments.recordedById,
        amount: payments.amount,
        method: payments.method,
      })
      .from(payments)
      .where(and(gte(payments.createdAt, start), lt(payments.createdAt, end))),
    client
      .select({
        userId: payments.verifiedById,
        recordedById: payments.recordedById,
        amount: payments.amount,
        method: payments.method,
      })
      .from(payments)
      .where(and(gte(payments.verifiedAt, start), lt(payments.verifiedAt, end))),
    client
      .select({ amount: payments.amount })
      .from(payments)
      .where(and(gte(payments.refundedAt, start), lt(payments.refundedAt, end))),
    client
      .select({ userId: auditLogs.userId })
      .from(auditLogs)
      .where(
        and(
          eq(auditLogs.action, 'invoice.void'),
          gte(auditLogs.createdAt, start),
          lt(auditLogs.createdAt, end),
        ),
      ),
    client
      .select({ amount: payments.amount })
      .from(payments)
      .where(and(eq(payments.status, 'pending'), eq(payments.method, 'cash'))),
  ])

  const people = new Map<string, DailyCashPerson>()
  const person = (userId: string): DailyCashPerson => {
    let row = people.get(userId)
    if (!row) {
      row = {
        userId,
        name: '',
        recordedCount: 0,
        recordedKobo: 0,
        cashRecordedKobo: 0,
        confirmedCount: 0,
        confirmedKobo: 0,
        selfConfirmedCount: 0,
        voidCount: 0,
      }
      people.set(userId, row)
    }
    return row
  }

  const byMethod: Record<string, number> = {}
  let recordedKobo = 0
  for (const p of recorded) {
    recordedKobo += p.amount
    byMethod[p.method] = (byMethod[p.method] ?? 0) + p.amount
    if (!p.userId) continue
    const row = person(p.userId)
    row.recordedCount += 1
    row.recordedKobo += p.amount
    if (p.method === 'cash') row.cashRecordedKobo += p.amount
  }

  let confirmedKobo = 0
  let onlineKobo = 0
  for (const p of confirmed) {
    confirmedKobo += p.amount
    if (!p.userId) {
      // Confirmed by the payment provider, not by a person.
      onlineKobo += p.amount
      continue
    }
    const row = person(p.userId)
    row.confirmedCount += 1
    row.confirmedKobo += p.amount
    if (p.recordedById === p.userId) row.selfConfirmedCount += 1
  }

  for (const v of voids) {
    if (v.userId) person(v.userId).voidCount += 1
  }

  const ids = [...people.keys()]
  if (ids.length) {
    const names = await client
      .select({ id: users.id, name: users.name })
      .from(users)
      .where(inArray(users.id, ids))
    const nameById = new Map(names.map((n) => [n.id, n.name]))
    for (const row of people.values()) row.name = nameById.get(row.userId) ?? 'Former user'
  }

  return {
    date,
    people: [...people.values()].sort((a, b) => b.recordedKobo - a.recordedKobo),
    totals: {
      recordedCount: recorded.length,
      recordedKobo,
      byMethod,
      confirmedCount: confirmed.length,
      confirmedKobo,
      onlineConfirmedKobo: onlineKobo,
      refundedCount: refunded.length,
      refundedKobo: refunded.reduce((sum, r) => sum + r.amount, 0),
      voidCount: voids.length,
    },
    cashAwaitingConfirmation: {
      count: pending.length,
      kobo: pending.reduce((sum, r) => sum + r.amount, 0),
    },
  }
}
