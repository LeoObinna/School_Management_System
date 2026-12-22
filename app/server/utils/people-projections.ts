/**
 * Role-based student projections (Phase 27 minimum-data principle).
 *
 * A permission such as `students.view` is necessary but not sufficient:
 * the accountant and the gate must never receive medical, religion,
 * home address or exit-notes fields. Routes project the student record
 * through the narrowest scope that still supports the role's job.
 *
 * Explicit allowlists (not blocklists) mean a future sensitive column is
 * excluded by default until deliberately added to a scope.
 */

export type StudentScope =
  | 'full' // admin, nurse, counsellor, the student and their guardians
  | 'academic' // teachers, HoD, exam officer
  | 'billing' // accountant
  | 'gate' // security, transport, reception

/** Identity + placement fields every authorized role may see. */
const IDENTITY_FIELDS = [
  'id',
  'admissionNumber',
  'firstName',
  'lastName',
  'otherNames',
  'gender',
  'dateOfBirth',
  'photoUrl',
  'status',
  'currentClassId',
  'currentSectionId',
  'enrolledAt',
  'campusId',
] as const

const PLACEMENT_FIELDS = ['entryType', 'createdAt', 'updatedAt'] as const

/**
 * Registration-form background and consents (Phase 2). Health details are
 * not columns here: they live in student_health_profiles behind
 * students.health.* and are never part of a directory projection.
 */
const REGISTRATION_FIELDS = [
  'stateOfOrigin',
  'lga',
  'homeLanguages',
  'nin',
  'previousSchool',
  'previousClass',
  'reasonForLeaving',
  'portalManagedByParent',
  'consentPhoto',
  'consentExcursion',
  'consentEmergencyTreatment',
  'consentsRecordedAt',
] as const

const SENSITIVE_PERSONAL_FIELDS = [
  'bloodGroup',
  'nationality',
  'religion',
  'address',
  'exitReason',
  'exitDate',
  'exitNotes',
  'deletedAt',
  'userId',
] as const

const SCOPE_FIELDS: Record<StudentScope, readonly string[]> = {
  full: [
    ...IDENTITY_FIELDS,
    ...PLACEMENT_FIELDS,
    ...SENSITIVE_PERSONAL_FIELDS,
    ...REGISTRATION_FIELDS,
    'familyId',
  ],
  // Teachers need to know whether photos and excursions are allowed.
  academic: [
    ...IDENTITY_FIELDS,
    ...PLACEMENT_FIELDS,
    'exitReason',
    'exitDate',
    'consentPhoto',
    'consentExcursion',
  ],
  // The bursar bills by family.
  billing: [...IDENTITY_FIELDS, ...PLACEMENT_FIELDS, 'familyId'],
  gate: [
    'id',
    'admissionNumber',
    'firstName',
    'lastName',
    'otherNames',
    'photoUrl',
    'status',
    'currentClassId',
    'currentSectionId',
    'campusId',
  ],
}

/** Roles whose job needs the complete student record. */
const FULL_SCOPE_ROLES = new Set([
  'super_admin',
  'admin',
  'owner',
  'nurse',
  'counsellor',
  'student',
  'parent',
])

const BILLING_SCOPE_ROLES = new Set(['accountant'])

const GATE_SCOPE_ROLES = new Set([
  'security',
  'head_of_security',
  'transport_officer',
  'receptionist',
])

const ACADEMIC_SCOPE_ROLES = new Set([
  'teacher',
  'head_of_department',
  'exam_officer',
  'librarian',
  'hr_officer',
  'it_officer',
])

/**
 * Most-restrictive-wins: any non-full role narrows the record, so a user
 * who is both a teacher and an accountant gets billing/academic scope
 * rather than the full admin record.
 */
export function studentScopeForRoles(
  roleSlugs: readonly string[],
): StudentScope {
  if (roleSlugs.some((slug) => GATE_SCOPE_ROLES.has(slug))) {
    return 'gate'
  }
  if (roleSlugs.some((slug) => BILLING_SCOPE_ROLES.has(slug))) {
    return 'billing'
  }
  if (roleSlugs.some((slug) => ACADEMIC_SCOPE_ROLES.has(slug))) {
    return 'academic'
  }
  if (roleSlugs.some((slug) => FULL_SCOPE_ROLES.has(slug))) {
    return 'full'
  }
  return 'gate'
}

export function projectStudent<T extends object>(
  student: T,
  scope: StudentScope,
): Partial<T> {
  const allowed = new Set(SCOPE_FIELDS[scope])
  const output: Record<string, unknown> = {}
  for (const [key, value] of Object.entries(student)) {
    if (allowed.has(key)) {
      output[key] = value
    }
  }
  return output as Partial<T>
}

/** Projects a paginated student list while preserving pagination meta. */
export function projectStudentPage<T extends object, M>(
  page: { data: T[]; meta: M },
  scope: StudentScope,
): { data: Partial<T>[]; meta: M } {
  return {
    data: page.data.map((student) => projectStudent(student, scope)),
    meta: page.meta,
  }
}
