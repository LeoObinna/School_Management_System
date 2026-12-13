/**
 * Per-guardian child permissions (spec §7.3, Phase 4).
 *
 * One portal account may be linked to several children with different
 * visibility, and a link can be time-boxed (`active_from`/`active_to`).
 * These predicates are pure so route/service guards and tests share one
 * authority; the server resolves the links from `student_parents` and
 * never accepts them from the client.
 */
import type { GuardianCapability, GuardianChildLink } from '../types'

/** Today as `YYYY-MM-DD` (UTC) — link windows are date-only. */
export function todayDateIso(now: Date = new Date()): string {
  return now.toISOString().slice(0, 10)
}

/**
 * A link is active when today is on/after `activeFrom` (when set) and
 * on/before `activeTo` (when set). ISO dates compare lexicographically.
 */
export function isGuardianLinkActive(
  link: Pick<GuardianChildLink, 'activeFrom' | 'activeTo'>,
  today: string = todayDateIso(),
): boolean {
  if (link.activeFrom && today < link.activeFrom) return false
  if (link.activeTo && today > link.activeTo) return false
  return true
}

/** Links currently in force. */
export function activeGuardianLinks(
  links: readonly GuardianChildLink[],
  today: string = todayDateIso(),
): GuardianChildLink[] {
  return links.filter((link) => isGuardianLinkActive(link, today))
}

/** Student ids the caller may act for today. */
export function guardianChildIds(
  links: readonly GuardianChildLink[],
  today: string = todayDateIso(),
): string[] {
  return [...new Set(activeGuardianLinks(links, today).map((l) => l.studentId))]
}

/** The link for one child, or undefined when not linked. */
export function findGuardianLink(
  links: readonly GuardianChildLink[],
  studentId: string,
): GuardianChildLink | undefined {
  return links.find((link) => link.studentId === studentId)
}

/** True when the link grants the capability. Absent link = no access. */
export function guardianAllows(
  link: GuardianChildLink | undefined,
  capability: GuardianCapability,
): boolean {
  if (!link) return false
  switch (capability) {
    case 'academic':
      return link.canViewAcademic
    case 'finance':
      return link.canViewFinance
    case 'medical':
      return link.canViewMedical
    case 'pickup':
      return link.canPickup
    case 'notifications':
      return link.canReceiveNotifications
  }
}

/**
 * Combined guard: an active link for the child that grants the
 * capability. Used by the parent-portal routes before any query.
 */
export function guardianCanAccessChild(
  links: readonly GuardianChildLink[],
  studentId: string,
  capability: GuardianCapability,
  today: string = todayDateIso(),
): boolean {
  const link = findGuardianLink(links, studentId)
  if (!link || !isGuardianLinkActive(link, today)) return false
  return guardianAllows(link, capability)
}
