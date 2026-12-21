/**
 * Pure rules for linking a login to the person record it belongs to.
 *
 * One person keeps one login. A staff member who is also a parent gains
 * the parent role on their existing account instead of a second account,
 * and every invitation can carry the record (pupil, parent, teacher,
 * staff) that acceptance should link.
 */

export type ProfileKind = 'student' | 'parent' | 'teacher' | 'staff'

export interface ProfileTargets {
  targetStudentId?: string | null
  targetParentId?: string | null
  targetTeacherId?: string | null
  targetStaffProfileId?: string | null
}

export interface ProfileLink {
  kind: ProfileKind
  id: string
}

/** The records an invitation asks to link, in a stable order. */
export function profileLinks(targets: ProfileTargets): ProfileLink[] {
  const links: ProfileLink[] = []
  if (targets.targetStudentId) links.push({ kind: 'student', id: targets.targetStudentId })
  if (targets.targetParentId) links.push({ kind: 'parent', id: targets.targetParentId })
  if (targets.targetTeacherId) links.push({ kind: 'teacher', id: targets.targetTeacherId })
  if (targets.targetStaffProfileId) {
    links.push({ kind: 'staff', id: targets.targetStaffProfileId })
  }
  return links
}

/** Role ids the account still lacks, without duplicates. */
export function missingRoleIds(
  currentRoleIds: readonly string[],
  wantedRoleIds: readonly string[],
): string[] {
  const current = new Set(currentRoleIds)
  return [...new Set(wantedRoleIds)].filter((roleId) => !current.has(roleId))
}

/**
 * Whether a record may be linked to `userId`: it must be unlinked, or
 * already linked to that same account. A record is never moved from
 * one login to another.
 */
export function canLinkProfile(
  linkedUserId: string | null | undefined,
  userId: string,
): boolean {
  return !linkedUserId || linkedUserId === userId
}

/** True when any slug is in the MFA-required list. */
export function rolesRequireMfa(
  slugs: readonly string[],
  mfaSlugs: readonly string[],
): boolean {
  return slugs.some((slug) => mfaSlugs.includes(slug))
}
