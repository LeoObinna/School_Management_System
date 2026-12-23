/**
 * Who may change whose account (security audit, December 2026).
 *
 * Roles are ranked. Ordinary roles (teacher, bursar, parent, pupil and
 * the rest) rank 1; admin 2; owner 3; super admin 4. The rules:
 *
 * - Granting or removing a role ranked 2 or more (admin, owner, super
 *   admin) needs an owner or super admin, who must rank at least as high
 *   as that role. An admin can never create another admin or an owner.
 * - Changing an account that holds such a role (its roles, email,
 *   password, activation or lock) needs an owner or super admin ranked
 *   at least as high as that account. An admin cannot reset the owner's
 *   password or change the owner's email.
 * - Nobody changes their own roles, resets their own password or
 *   deactivates their own account through the admin screens; their own
 *   password goes through the normal "change password" flow.
 *
 * Pure: the routes load the role slugs and call these.
 */

/**
 * Roles whose accounts must sign in with two-factor. Invitations, user
 * creation, role changes, the seed and migration 0034_account_safety all use this.
 */
export const MFA_REQUIRED_ROLE_SLUGS = [
  'super_admin',
  'admin',
  'owner',
  'accountant',
  'security',
] as const

export function requiresMfa(slugs: readonly string[]): boolean {
  return slugs.some((s) => (MFA_REQUIRED_ROLE_SLUGS as readonly string[]).includes(s))
}

export const ROLE_RANK: Readonly<Record<string, number>> = {
  super_admin: 4,
  owner: 3,
  admin: 2,
}

/** Rank at or above which a role is privileged. */
export const PRIVILEGED_RANK = 2
/** Lowest rank that may manage privileged roles and accounts (owner). */
export const MANAGER_RANK = 3

export function roleRank(slug: string): number {
  return ROLE_RANK[slug] ?? 1
}

export function rankOf(slugs: readonly string[]): number {
  return slugs.reduce((max, slug) => Math.max(max, roleRank(slug)), 0)
}

export type AccountAction =
  | 'grant_roles'
  | 'change_roles'
  | 'edit'
  | 'reset_password'
  | 'deactivate'
  | 'unlock'

export interface AccountDecision {
  allowed: boolean
  reason?: string
}

const ALLOW: AccountDecision = { allowed: true }

/**
 * Whether `actorRoles` may give (or take away) the roles in `roleSlugs`.
 */
export function canAssignRoles(
  actorRoles: readonly string[],
  roleSlugs: readonly string[],
): AccountDecision {
  const actor = rankOf(actorRoles)
  const top = rankOf(roleSlugs)
  if (top < PRIVILEGED_RANK) return ALLOW
  if (actor < MANAGER_RANK) {
    return {
      allowed: false,
      reason: 'Only the owner can give or remove the admin, owner or super admin roles.',
    }
  }
  if (top > actor) {
    return { allowed: false, reason: 'You cannot give or remove a role above your own.' }
  }
  return ALLOW
}

/**
 * Whether `actorRoles` may act on an account that holds `targetRoles`.
 */
export function canManageAccount(input: {
  actorId: string
  actorRoles: readonly string[]
  targetId: string
  targetRoles: readonly string[]
  action: AccountAction
}): AccountDecision {
  const self = input.actorId === input.targetId
  if (self && input.action !== 'edit' && input.action !== 'unlock') {
    const reason =
      input.action === 'reset_password'
        ? 'Change your own password from your account page.'
        : 'You cannot change your own roles or deactivate your own account.'
    return { allowed: false, reason }
  }
  if (self) return ALLOW
  const actor = rankOf(input.actorRoles)
  const target = rankOf(input.targetRoles)
  if (target < PRIVILEGED_RANK) return ALLOW
  if (actor < MANAGER_RANK || target > actor) {
    return {
      allowed: false,
      reason: 'Only the owner can change an admin, owner or super admin account.',
    }
  }
  return ALLOW
}

/**
 * Pure: whether removing `targetId` from the active owners (by role
 * change or deactivation) would leave the school with none.
 */
export function wouldRemoveLastOwner(input: {
  activeOwnerIds: readonly string[]
  targetId: string
  targetKeepsOwner: boolean
}): boolean {
  if (input.targetKeepsOwner) return false
  if (!input.activeOwnerIds.includes(input.targetId)) return false
  return input.activeOwnerIds.filter((id) => id !== input.targetId).length === 0
}
