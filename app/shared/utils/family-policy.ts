/**
 * What counts as a family (school decision, December 2026).
 *
 * Every household keeps a record so its bill and counter payments work,
 * but the school only calls it a family once a parent has more than one
 * child registered at the school. A one-child household stays in the
 * background: no family number or "family" wording on its bill, and it
 * is left out of the families list unless staff ask for it.
 */

/** Pupil statuses that count as registered at the school today. */
export const REGISTERED_PUPIL_STATUSES = ['admitted', 'enrolled', 'active'] as const

/** Smallest number of registered pupils that makes a household a family. */
export const FAMILY_MIN_PUPILS = 2

export function isRegisteredPupil(status: string): boolean {
  return (REGISTERED_PUPIL_STATUSES as readonly string[]).includes(status)
}

/** Pure: whether a household with these pupil statuses is a family. */
export function isFamilyHousehold(pupilStatuses: readonly string[]): boolean {
  return pupilStatuses.filter(isRegisteredPupil).length >= FAMILY_MIN_PUPILS
}
