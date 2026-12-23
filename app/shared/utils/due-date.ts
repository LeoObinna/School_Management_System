/**
 * Default due date for term bills (workflow audit, December 2026,
 * finding 17). Bills with no due date never became overdue, so reminders
 * and debt reports missed them.
 *
 * The default is two weeks after the term starts. When billing runs late
 * in the term, the family still gets at least a week, so a bill is never
 * overdue the moment it is issued. A date entered by the bursar wins.
 */
export const DEFAULT_FEE_DUE_DAYS = 14
export const MIN_FEE_NOTICE_DAYS = 7

function isoDay(date: Date): string {
  return date.toISOString().slice(0, 10)
}

function addDays(date: Date, days: number): Date {
  const copy = new Date(date.getTime())
  copy.setUTCDate(copy.getUTCDate() + days)
  return copy
}

export function defaultTermDueDate(
  termStartDate: string | null | undefined,
  today: Date = new Date(),
): string {
  const todayStart = new Date(`${isoDay(today)}T00:00:00Z`)
  const earliest = addDays(todayStart, MIN_FEE_NOTICE_DAYS)
  const start = termStartDate ? new Date(`${termStartDate.slice(0, 10)}T00:00:00Z`) : null
  if (!start || Number.isNaN(start.getTime())) {
    return isoDay(addDays(todayStart, DEFAULT_FEE_DUE_DAYS))
  }
  const fromTerm = addDays(start, DEFAULT_FEE_DUE_DAYS)
  return isoDay(fromTerm > earliest ? fromTerm : earliest)
}
