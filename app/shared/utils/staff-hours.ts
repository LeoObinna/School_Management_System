/**
 * Pure staff-time arithmetic (requirements §6 / §17).
 *
 * Gate logs record individual in/out scans; payroll reconciliation needs
 * whole-day hours, late minutes and approved-leave context. Keeping the
 * maths here makes it testable without D1.
 */

export function countLeaveDays(startDate: string, endDate: string): number {
  const start = Date.parse(`${startDate}T00:00:00Z`)
  const end = Date.parse(`${endDate}T00:00:00Z`)
  if (!Number.isFinite(start) || !Number.isFinite(end) || end < start) return 0
  return Math.floor((end - start) / 86_400_000) + 1
}

/** Minutes between two ISO timestamps; 0 when the interval is invalid. */
export function minutesBetween(fromIso: string, toIso: string): number {
  const from = Date.parse(fromIso)
  const to = Date.parse(toIso)
  if (!Number.isFinite(from) || !Number.isFinite(to) || to <= from) return 0
  return Math.floor((to - from) / 60_000)
}

/** Minutes late relative to an HH:MM expected start on the same day. */
export function lateMinutesFor(
  arrivedIso: string,
  expectedStart: string,
): number {
  const arrived = Date.parse(arrivedIso)
  if (!Number.isFinite(arrived)) return 0
  const [hh, mm] = expectedStart.split(':').map((p) => Number(p))
  if (!Number.isFinite(hh) || !Number.isFinite(mm)) return 0
  const day = arrivedIso.slice(0, 10)
  const expected = Date.parse(
    `${day}T${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}:00.000Z`,
  )
  if (!Number.isFinite(expected)) return 0
  return Math.max(0, Math.floor((arrived - expected) / 60_000))
}

/** Minutes left before an HH:MM expected end on the same day. */
export function earlyDepartureMinutesFor(
  leftIso: string,
  expectedEnd: string,
): number {
  const left = Date.parse(leftIso)
  if (!Number.isFinite(left)) return 0
  const [hh, mm] = expectedEnd.split(':').map((p) => Number(p))
  if (!Number.isFinite(hh) || !Number.isFinite(mm)) return 0
  const day = leftIso.slice(0, 10)
  const expected = Date.parse(
    `${day}T${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}:00.000Z`,
  )
  if (!Number.isFinite(expected)) return 0
  return Math.max(0, Math.floor((expected - left) / 60_000))
}

export interface GateScan {
  direction: 'in' | 'out'
  occurredAt: string
}

export interface DayHours {
  date: string
  workedMinutes: number
  firstIn: string | null
  lastOut: string | null
}

/**
 * Collapses one day of scans into worked minutes. Scans are sorted by
 * time; each `in` opens an interval and the next `out` closes it. An
 * unmatched final `in` (still on site) contributes nothing so hours are
 * only counted once the day is closed.
 */
export function computeDayHours(
  scans: GateScan[],
  day: string,
): DayHours {
  const sorted = [...scans]
    .filter((s) => s.occurredAt.slice(0, 10) === day)
    .sort((a, b) => a.occurredAt.localeCompare(b.occurredAt))
  let openAt: string | null = null
  let workedMinutes = 0
  let firstIn: string | null = null
  let lastOut: string | null = null
  for (const scan of sorted) {
    if (scan.direction === 'in') {
      if (!openAt) openAt = scan.occurredAt
      if (!firstIn) firstIn = scan.occurredAt
    } else if (scan.direction === 'out' && openAt) {
      workedMinutes += minutesBetween(openAt, scan.occurredAt)
      openAt = null
      lastOut = scan.occurredAt
    }
  }
  return { date: day, workedMinutes, firstIn, lastOut }
}

/** Inclusive list of YYYY-MM-DD days between two dates. */
export function eachDay(from: string, to: string): string[] {
  const start = Date.parse(`${from}T00:00:00Z`)
  const end = Date.parse(`${to}T00:00:00Z`)
  if (!Number.isFinite(start) || !Number.isFinite(end) || end < start) return []
  const days: string[] = []
  for (let t = start; t <= end; t += 86_400_000) {
    days.push(new Date(t).toISOString().slice(0, 10))
  }
  return days
}

/** True when a date falls inside an inclusive leave range. */
export function dateWithin(date: string, start: string, end: string): boolean {
  return date >= start && date <= end
}
