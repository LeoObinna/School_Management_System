/**
 * Staff register rules (Phase 2).
 *
 * `staff_profiles` is the employee register for every staff member and the
 * row payroll, salaries, payslips, contracts and leave point at. Teachers
 * also have a `teachers` row for class and subject work. The two rows share
 * identity and contact fields; these pure helpers decide which fields are
 * copied across when either side changes, so the records never drift.
 */

/** Fields held on both a teacher and their staff register row. */
export const SHARED_TEACHER_STAFF_FIELDS = [
  'staffNumber',
  'firstName',
  'lastName',
  'otherNames',
  'email',
  'phone',
  'gender',
  'hiredAt',
  'address',
  'qualification',
  'isActive',
  'userId',
  'campusId',
] as const

export type SharedTeacherStaffField =
  (typeof SHARED_TEACHER_STAFF_FIELDS)[number]

type SharedValues = Partial<Record<SharedTeacherStaffField, unknown>>

/** Picks the shared fields present in `input` (undefined keys are skipped). */
export function sharedFieldUpdate(input: object): SharedValues {
  const out: SharedValues = {}
  const source = input as Record<string, unknown>
  for (const field of SHARED_TEACHER_STAFF_FIELDS) {
    if (field in source && source[field] !== undefined) {
      out[field] = source[field]
    }
  }
  return out
}

/** Values for the staff register row created alongside a new teacher. */
export function registerRowForTeacher(
  teacherId: string,
  teacher: object,
): SharedValues & {
  teacherId: string
  staffCategory: 'teaching'
  jobTitle: string
} {
  return {
    ...sharedFieldUpdate(teacher),
    teacherId,
    staffCategory: 'teaching',
    jobTitle: 'Teacher',
  }
}

/**
 * Teaching register rows are deactivated from the teacher record, so the
 * class and subject side is closed off at the same time.
 */
export function canDeactivateFromRegister(row: {
  staffCategory: string
  teacherId: string | null
}): boolean {
  return !(row.staffCategory === 'teaching' && row.teacherId)
}
