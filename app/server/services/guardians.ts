/**
 * Guardian link administration (Phase 4, spec §7.3).
 *
 * The per-child permission flags live on `student_parents`; admissions
 * sets them when a guardian is captured, and this service lets an
 * authorized admin correct them later without touching the parent
 * record itself. The parent portal enforces the flags server-side
 * (see services/parents-self.ts).
 */
import { and, eq } from 'drizzle-orm'
import { studentParents } from '../../database/schema'
import type { GuardianChildLink } from '../../shared/types'
import type { GuardianChildPermissionsUpdate } from '../../shared/schemas/parents'
import { smsNotFound } from '../utils/http-errors'
import type { SmsDb } from '../utils/pagination'

async function db(): Promise<SmsDb> {
  return (await import('../utils/db')).db
}

/** One guardian link row (all permissions, active window). */
export async function getGuardianLink(
  parentId: string,
  studentId: string,
): Promise<GuardianChildLink> {
  const client = await db()
  const [row] = await client
    .select({
      studentId: studentParents.studentId,
      relationship: studentParents.relationship,
      isPrimary: studentParents.isPrimary,
      canViewAcademic: studentParents.canViewAcademic,
      canViewFinance: studentParents.canViewFinance,
      canViewMedical: studentParents.canViewMedical,
      canPickup: studentParents.canPickup,
      canReceiveNotifications: studentParents.canReceiveNotifications,
      activeFrom: studentParents.activeFrom,
      activeTo: studentParents.activeTo,
    })
    .from(studentParents)
    .where(
      and(
        eq(studentParents.parentId, parentId),
        eq(studentParents.studentId, studentId),
      ),
    )
    .limit(1)
  if (!row) throw smsNotFound('Guardian link not found.')
  return row as GuardianChildLink
}

/**
 * Applies a partial permission update to one (parent, student) link.
 * Throws 404 when the link does not exist; dates are date-only strings.
 */
export async function updateGuardianChildPermissions(
  parentId: string,
  studentId: string,
  input: GuardianChildPermissionsUpdate,
): Promise<GuardianChildLink> {
  const client = await db()
  const before = await getGuardianLink(parentId, studentId)

  await client
    .update(studentParents)
    .set({
      ...(input.canViewAcademic !== undefined && {
        canViewAcademic: input.canViewAcademic,
      }),
      ...(input.canViewFinance !== undefined && {
        canViewFinance: input.canViewFinance,
      }),
      ...(input.canViewMedical !== undefined && {
        canViewMedical: input.canViewMedical,
      }),
      ...(input.canPickup !== undefined && { canPickup: input.canPickup }),
      ...(input.canReceiveNotifications !== undefined && {
        canReceiveNotifications: input.canReceiveNotifications,
      }),
      ...(input.activeFrom !== undefined && { activeFrom: input.activeFrom }),
      ...(input.activeTo !== undefined && { activeTo: input.activeTo }),
    })
    .where(
      and(
        eq(studentParents.parentId, parentId),
        eq(studentParents.studentId, studentId),
      ),
    )

  return getGuardianLink(parentId, studentId)
}
