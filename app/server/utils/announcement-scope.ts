/**
 * Which targeted notices a pupil or parent may read.
 *
 * A notice can carry explicit targets (a class, a section, a person, all
 * parents). Notification fan-out already honoured them, but the pupil and
 * parent notice lists did not, so a notice for Primary 3 showed to every
 * pupil (workflow audit, December 2026). A notice with no targets is
 * governed by its audience alone; a targeted notice shows only when one
 * target matches the viewer.
 */
import { inArray, sql, type SQL } from 'drizzle-orm'
import { students } from '../../database/schema'
import type { SmsDb } from './pagination'
import type { ActorProfile } from './auth/actor'

export interface FamilyTargetViewer {
  userId: string
  isParent: boolean
  classIds: string[]
  sectionIds: string[]
}

/** Class and section of the pupil, or of each of the parent's children. */
export async function familyTargetViewer(
  client: SmsDb,
  actor: Pick<ActorProfile, 'userId' | 'studentId' | 'children' | 'teacherId' | 'isStaff'>,
): Promise<FamilyTargetViewer | null> {
  if (actor.teacherId) return null
  const studentIds = actor.studentId ? [actor.studentId] : actor.children
  if (studentIds.length === 0) return null
  const rows = await client
    .select({
      classId: students.currentClassId,
      sectionId: students.currentSectionId,
    })
    .from(students)
    .where(inArray(students.id, studentIds))
  return {
    userId: actor.userId,
    isParent: !actor.studentId,
    classIds: [...new Set(rows.map((r) => r.classId).filter((v): v is string => Boolean(v)))],
    sectionIds: [...new Set(rows.map((r) => r.sectionId).filter((v): v is string => Boolean(v)))],
  }
}

function inList(values: string[]): SQL {
  if (values.length === 0) return sql`(NULL)`
  return sql`(${sql.join(values.map((v) => sql`${v}`), sql`, `)})`
}

/**
 * WHERE fragment over `announcements`: untargeted, or targeted at the
 * viewer. Uses a raw outer reference because single-table selects drop
 * the table name from column references inside subqueries.
 */
export function familyTargetFilter(viewer: FamilyTargetViewer): SQL {
  const announcementId = sql.raw('"announcements"."id"')
  return sql`(
    NOT EXISTS (
      SELECT 1 FROM announcement_targets t WHERE t.announcement_id = ${announcementId}
    )
    OR EXISTS (
      SELECT 1 FROM announcement_targets t
      WHERE t.announcement_id = ${announcementId}
        AND (
          t.target_type = 'public'
          OR (t.target_type = 'all_parents' AND ${viewer.isParent ? 1 : 0} = 1)
          OR (t.target_type = 'class' AND t.target_id IN ${inList(viewer.classIds)})
          OR (t.target_type = 'section' AND t.target_id IN ${inList(viewer.sectionIds)})
          OR (t.target_type = 'user' AND t.target_id = ${viewer.userId})
        )
    )
  )`
}

/** The same rule for one notice whose targets are already loaded. */
export function targetsAllowViewer(
  targets: ReadonlyArray<{ targetType: string; targetId: string | null }>,
  viewer: FamilyTargetViewer,
): boolean {
  if (targets.length === 0) return true
  return targets.some((t) => {
    switch (t.targetType) {
      case 'public':
        return true
      case 'all_parents':
        return viewer.isParent
      case 'class':
        return t.targetId !== null && viewer.classIds.includes(t.targetId)
      case 'section':
        return t.targetId !== null && viewer.sectionIds.includes(t.targetId)
      case 'user':
        return t.targetId === viewer.userId
      default:
        return false
    }
  })
}
