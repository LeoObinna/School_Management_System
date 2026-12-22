/**
 * Row-level access rules for the people directory (README §7).
 *
 * `students.view` / `parents.view` are granted to teachers and parents as
 * well as staff, so the permission alone must never be treated as
 * "see every person in the school". This module resolves the caller's
 * business scope once per request and provides the pure predicates used
 * by the directory endpoints:
 *
 *  - staff (admin or holder of the route's staff permission) see everything;
 *  - a parent sees only their linked children;
 *  - a teacher sees only students in classes they teach;
 *  - a student sees only themself;
 *  - everyone else sees nothing.
 */
import type { H3Event } from 'h3'
import { and, eq, inArray, isNull, or, sql, type SQL } from 'drizzle-orm'
import { parents, students } from '../../../database/schema'
import {
  resolveActorProfile,
  teacherTaughtClassIds,
} from './actor'

export interface PeopleAccess {
  userId: string
  /** True for admins and callers holding the route's staff permission. */
  isStaff: boolean
  studentId: string | null
  parentId: string | null
  /** Student ids linked to the caller as a parent. */
  childIds: string[]
  /** Class ids the caller teaches. */
  taughtClassIds: string[]
}

interface StudentRowLike {
  id: string
  currentClassId: string | null
}

interface ParentRowLike {
  id: string
  userId: string | null
}

/**
 * Permissions that make a caller "staff" for the school-wide pupil
 * directory (list and single record). The bursar bills every pupil, so
 * invoices.create counts; the record is still narrowed to the billing
 * projection by role.
 */
export const STUDENT_DIRECTORY_STAFF_PERMISSIONS = [
  'students.create',
  'invoices.create',
] as const

/** Resolves the caller's people-directory scope (one query set per request). */
export async function resolvePeopleAccess(
  event: H3Event,
  staffPermission: string | readonly string[],
): Promise<PeopleAccess> {
  const actor = await resolveActorProfile(event, staffPermission)
  const { db } = await import('../db')

  const parentRow = await db
    .select({ id: parents.id })
    .from(parents)
    .where(and(eq(parents.userId, actor.userId), isNull(parents.deletedAt)))
    .limit(1)

  const taughtClassIds = actor.teacherId
    ? await teacherTaughtClassIds(db, actor.teacherId)
    : []

  return {
    userId: actor.userId,
    isStaff: actor.isStaff,
    studentId: actor.studentId,
    parentId: parentRow[0]?.id ?? null,
    childIds: actor.children,
    taughtClassIds,
  }
}

/** Pure: may the caller read this student record? */
export function canReadStudentRow(
  access: PeopleAccess,
  row: StudentRowLike,
): boolean {
  if (access.isStaff) return true
  if (access.studentId === row.id) return true
  if (access.childIds.includes(row.id)) return true
  if (row.currentClassId && access.taughtClassIds.includes(row.currentClassId)) {
    return true
  }
  return false
}

/** Pure: may the caller read this guardian record? */
export function canReadParentRow(
  access: PeopleAccess,
  row: ParentRowLike,
): boolean {
  if (access.isStaff) return true
  return access.parentId !== null && access.parentId === row.id
}

/**
 * WHERE clause for `listStudents` that narrows the directory to the
 * caller's scope. Staff get `undefined` (no extra constraint).
 */
export function studentDirectoryFilter(
  access: PeopleAccess,
): SQL | undefined {
  if (access.isStaff) return undefined

  const clauses: SQL[] = []
  if (access.childIds.length > 0) {
    clauses.push(inArray(students.id, access.childIds))
  }
  if (access.studentId) {
    clauses.push(eq(students.id, access.studentId))
  }
  if (access.taughtClassIds.length > 0) {
    clauses.push(inArray(students.currentClassId, access.taughtClassIds))
  }

  if (clauses.length === 0) return sql`1 = 0`
  return clauses.length === 1 ? clauses[0]! : or(...clauses)!
}
