/**
 * Route guard for account management (security audit, December 2026).
 * Loads role slugs from the database and applies the pure rules in
 * shared/utils/account-authority.ts, throwing 403 with a plain reason.
 */
import { and, eq, inArray, isNull } from 'drizzle-orm'
import { roles, userRoles, users } from '../../../database/schema'
import {
  canAssignRoles,
  canManageAccount,
  wouldRemoveLastOwner,
  type AccountAction,
} from '../../../shared/utils/account-authority'
import { smsConflict, smsForbidden } from '../http-errors'
import type { AuthContext } from './context'

async function db() {
  return (await import('../db')).db
}

export async function roleSlugsForUser(userId: string): Promise<string[]> {
  const client = await db()
  const rows = await client
    .select({ slug: roles.slug })
    .from(userRoles)
    .innerJoin(roles, eq(userRoles.roleId, roles.id))
    .where(eq(userRoles.userId, userId))
  return rows.map((r) => r.slug)
}

export async function roleSlugsForIds(roleIds: readonly string[]): Promise<string[]> {
  if (roleIds.length === 0) return []
  const client = await db()
  const rows = await client
    .select({ slug: roles.slug })
    .from(roles)
    .where(inArray(roles.id, [...roleIds]))
  return rows.map((r) => r.slug)
}

async function activeOwnerIds(): Promise<string[]> {
  const client = await db()
  const rows = await client
    .select({ id: users.id })
    .from(userRoles)
    .innerJoin(roles, eq(userRoles.roleId, roles.id))
    .innerJoin(users, eq(userRoles.userId, users.id))
    .where(and(eq(roles.slug, 'owner'), eq(users.isActive, true), isNull(users.deletedAt)))
  return [...new Set(rows.map((r) => r.id))]
}

/** Refuses giving any of `roleIds` unless the actor outranks them. */
export async function assertCanAssignRoles(auth: AuthContext, roleIds: readonly string[]) {
  const decision = canAssignRoles(auth.roles, await roleSlugsForIds(roleIds))
  if (!decision.allowed) throw smsForbidden(decision.reason)
}

/** Refuses acting on the target account unless the actor outranks it. */
export async function assertCanManageAccount(
  auth: AuthContext,
  targetId: string,
  action: AccountAction,
): Promise<string[]> {
  const targetRoles = await roleSlugsForUser(targetId)
  const decision = canManageAccount({
    actorId: auth.user.id,
    actorRoles: auth.roles,
    targetId,
    targetRoles,
    action,
  })
  if (!decision.allowed) throw smsForbidden(decision.reason)
  return targetRoles
}

/**
 * Role changes: the actor must outrank the account, every role being
 * added and every role being removed, and the school must keep an owner.
 */
export async function assertCanChangeRoles(
  auth: AuthContext,
  targetId: string,
  nextRoleIds: readonly string[],
) {
  const current = await assertCanManageAccount(auth, targetId, 'change_roles')
  const next = await roleSlugsForIds(nextRoleIds)
  const added = next.filter((s) => !current.includes(s))
  const removed = current.filter((s) => !next.includes(s))
  const decision = canAssignRoles(auth.roles, [...added, ...removed])
  if (!decision.allowed) throw smsForbidden(decision.reason)
  if (
    wouldRemoveLastOwner({
      activeOwnerIds: await activeOwnerIds(),
      targetId,
      targetKeepsOwner: next.includes('owner'),
    })
  ) {
    throw smsConflict('The school must keep at least one owner. Make someone else owner first.')
  }
}

/** Deactivation: as manage-account, and the school must keep an owner. */
export async function assertCanDeactivate(auth: AuthContext, targetId: string) {
  await assertCanManageAccount(auth, targetId, 'deactivate')
  if (
    wouldRemoveLastOwner({
      activeOwnerIds: await activeOwnerIds(),
      targetId,
      targetKeepsOwner: false,
    })
  ) {
    throw smsConflict('The school must keep at least one owner. Make someone else owner first.')
  }
}
