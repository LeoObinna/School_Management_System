/**
 * Teaching scope policy (§7.3).
 *
 * A teacher may only act on classes/subjects they are actively assigned
 * to for the session. A Head of Department is still a teacher plus a
 * department restriction: exam-paper moderation is limited to papers
 * whose subjects all belong to their department.
 */

export interface TeachingAssignment {
  sessionId: string
  classId: string
  sectionId: string | null
  subjectId: string
}

export interface TeachingTarget {
  sessionId: string
  classId: string
  subjectId?: string | null
  sectionId?: string | null
}

/**
 * True when the assignment covers the target session/class and, when
 * requested, the subject and section. A whole-class assignment (null
 * section) covers every section of that class.
 */
export function assignmentCovers(
  assignment: TeachingAssignment,
  target: TeachingTarget,
): boolean {
  if (assignment.sessionId !== target.sessionId) return false
  if (assignment.classId !== target.classId) return false
  if (target.subjectId && assignment.subjectId !== target.subjectId) {
    return false
  }
  if (
    target.sectionId &&
    assignment.sectionId !== null &&
    assignment.sectionId !== target.sectionId
  ) {
    return false
  }
  return true
}

/** True when any assignment covers the target. */
export function hasTeachingAssignment(
  assignments: readonly TeachingAssignment[],
  target: TeachingTarget,
): boolean {
  return assignments.some((assignment) => assignmentCovers(assignment, target))
}

/**
 * Roles that may moderate any department's paper (school-wide scope).
 * A caller with only the Head of Department role remains department
 * scoped.
 */
export function isDepartmentScopedModerator(
  roleSlugs: readonly string[],
): boolean {
  const globalRoles = ['super_admin', 'admin', 'exam_officer']
  if (roleSlugs.some((role) => globalRoles.includes(role))) {
    return false
  }
  return roleSlugs.includes('head_of_department')
}

/**
 * True when every exam subject belongs to the moderator's department.
 * A paper containing a subject outside the department (or an
 * unassigned subject) cannot be moderated by that HoD.
 */
export function departmentCoversSubjects(
  departmentId: string | null,
  subjectDepartmentIds: readonly (string | null)[],
): boolean {
  if (!departmentId) return false
  if (subjectDepartmentIds.length === 0) return false
  return subjectDepartmentIds.every((id) => id === departmentId)
}

export interface ExamModerationScope {
  roleSlugs: readonly string[]
  departmentId: string | null
  subjectDepartmentIds: readonly (string | null)[]
}

/** Whether the actor may decide on this exam paper (§7.3). */
export function canModerateExamPaper(scope: ExamModerationScope): boolean {
  if (!isDepartmentScopedModerator(scope.roleSlugs)) {
    return true
  }
  return departmentCoversSubjects(
    scope.departmentId,
    scope.subjectDepartmentIds,
  )
}
