/**
 * People services (README §14, Phase 4).
 *
 * Students, parents, teachers and staff profile CRUD, student-parent
 * guardian links and student enrollment lifecycle. Person profiles are
 * soft-deleted (`deletedAt`) so historical academic/financial records
 * keep their references. Enrollment records carry full session/term/
 * class/section context and are never inferred from the student's
 * current placement convenience column.
 */
import {
  and,
  asc,
  desc,
  eq,
  like,
  isNull,
  or,
  sql,
  type SQL,
} from 'drizzle-orm'
import {
  students,
  parents,
  teachers,
  staffProfiles,
  studentParents,
  studentEnrollments,
  classes,
  sections,
  academicSessions,
  terms,
  users,
} from '../../database/schema'
import type {
  EnrollmentCreate,
  EnrollmentListQuery,
  EnrollmentUpdate,
  ParentCreate,
  ParentListQuery,
  ParentUpdate,
  StaffCreate,
  StaffListQuery,
  StaffUpdate,
  StudentCreate,
  StudentExitCreate,
  StudentListQuery,
  StudentParentBody,
  StudentParentUpdate,
  StudentUpdate,
  TeacherCreate,
  TeacherListQuery,
  TeacherUpdate,
} from '../../shared/schemas'
import type {
  Parent,
  ParentChildDetail,
  StaffProfile,
  Student,
  StudentEnrollmentDetail,
  StudentParent as StudentParentRow,
  StudentParentDetail,
  StudentProfileDetail,
  Teacher,
} from '../../shared/types'
import {
  isForeignKeyViolation,
  isUniqueViolation,
  smsConflict,
  smsFieldError,
  smsNotFound,
} from '../utils/http-errors'
import {
  runBatch,
  smsPaginate,
  type D1BatchItem,
  type SmsDb,
} from '../utils/pagination'
import {
  canDeactivateFromRegister,
  registerRowForTeacher,
  sharedFieldUpdate,
} from '../utils/staff-register'
import { STUDENT_CONSENT_FIELDS } from '../../shared/schemas'
import { toJsonList, toJsonModel } from '../utils/serialize'

async function db(): Promise<SmsDb> {
  return (await import('../utils/db')).db
}

// Escapes a user search term for a LIKE pattern.
function likePattern(search: string): string {
  return `%${search.replace(/[\\%_]/g, '\\$&')}%`
}

// ---------------------------------------------------------------------------
// Students
// ---------------------------------------------------------------------------

const activeStudent = isNull(students.deletedAt)

/** Stamps `consentsRecordedAt` whenever a consent answer is recorded. */
function withConsentStamp<T extends object>(values: T): T & { consentsRecordedAt?: string } {
  const touched = STUDENT_CONSENT_FIELDS.some(
    (field) => (values as Record<string, unknown>)[field] !== undefined,
  )
  return touched ? { ...values, consentsRecordedAt: new Date().toISOString() } : values
}

function familyFieldError(e: unknown): never | void {
  if (isForeignKeyViolation(e)) {
    throw smsFieldError('familyId', 'Family not found.')
  }
}

export async function listStudents(
  query: StudentListQuery,
  extraWhere?: SQL,
) {
  const client = await db()
  const where: SQL[] = [activeStudent]
  if (extraWhere) {
    where.push(extraWhere)
  }
  if (query.status) {
    where.push(eq(students.status, query.status))
  }
  if (query.currentClassId) {
    where.push(eq(students.currentClassId, query.currentClassId))
  }
  if (query.search) {
    const pattern = likePattern(query.search)
    const searchExpr = or(
      like(students.firstName, pattern),
      like(students.lastName, pattern),
      like(students.admissionNumber, pattern),
    )
    if (searchExpr) {
      where.push(searchExpr)
    }
  }
  return smsPaginate<Student>(client, {
    table: students,
    where: and(...where),
    orderBy: [asc(students.admissionNumber)],
    page: query.page,
    perPage: query.perPage,
  })
}

export interface StudentExportRow {
  id: string
  admissionNumber: string
  firstName: string
  lastName: string
  status: string
  className: string | null
  guardianName: string | null
  guardianEmail: string | null
  guardianPhone: string | null
}

/**
 * Returns the active student directory joined to current class and
 * primary guardian, for CSV export (README §41 Phase 11). Capped at
 * 5000 rows — school-scale, not a paginated listing.
 */
export async function listStudentsForExport(): Promise<StudentExportRow[]> {
  const client = await db()
  // Left-join the primary guardian via student_parents. The join is
  // correlated; we filter on is_primary inside the ON clause so a
  // student with no primary guardian still appears with nulls.
  const rows = await client
    .select({
      id: students.id,
      admissionNumber: students.admissionNumber,
      firstName: students.firstName,
      lastName: students.lastName,
      status: students.status,
      className: classes.name,
      guardianFirstName: parents.firstName,
      guardianLastName: parents.lastName,
      guardianEmail: parents.email,
      guardianPhone: parents.phone,
    })
    .from(students)
    .leftJoin(classes, eq(students.currentClassId, classes.id))
    .leftJoin(
      studentParents,
      and(
        eq(studentParents.studentId, students.id),
        eq(studentParents.isPrimary, true),
      ),
    )
    .leftJoin(parents, eq(studentParents.parentId, parents.id))
    .where(activeStudent)
    .orderBy(asc(students.admissionNumber))
    .limit(5000)

  return rows.map((r) => ({
    id: r.id,
    admissionNumber: r.admissionNumber,
    firstName: r.firstName,
    lastName: r.lastName,
    status: r.status,
    className: r.className ?? null,
    guardianName:
      r.guardianFirstName || r.guardianLastName
        ? [r.guardianFirstName, r.guardianLastName]
            .filter(Boolean)
            .join(' ')
        : null,
    guardianEmail: r.guardianEmail ?? null,
    guardianPhone: r.guardianPhone ?? null,
  }))
}

export async function getStudentOrThrow(id: string): Promise<Student> {
  const client = await db()
  const [row] = await client
    .select()
    .from(students)
    .where(and(eq(students.id, id), activeStudent))
    .limit(1)
  if (!row) {
    throw smsNotFound('Student not found.')
  }
  return toJsonModel<Student>(row)
}

export async function createStudent(
  input: StudentCreate,
): Promise<Student> {
  const client = await db()
  const values = withConsentStamp({ ...input })
  if (values.otherNames === '') {
    values.otherNames = undefined
  }
  try {
    const [row] = await client
      .insert(students)
      .values(values)
      .returning()
    return toJsonModel<Student>(row)
  } catch (e) {
    if (isUniqueViolation(e)) {
      throw smsConflict('A student with this admission number already exists.')
    }
    familyFieldError(e)
    throw e
  }
}

export async function updateStudent(
  id: string,
  input: StudentUpdate,
): Promise<Student> {
  const client = await db()
  await getStudentOrThrow(id)
  const values = withConsentStamp({ ...input, updatedAt: new Date().toISOString() })
  if (values.otherNames === '') {
    values.otherNames = undefined
  }
  try {
    const [row] = await client
      .update(students)
      .set(values)
      .where(and(eq(students.id, id), activeStudent))
      .returning()
    if (!row) {
      throw smsNotFound('Student not found.')
    }
    return toJsonModel<Student>(row)
  } catch (e) {
    if (isUniqueViolation(e)) {
      throw smsConflict('A student with this admission number already exists.')
    }
    familyFieldError(e)
    throw e
  }
}

export async function archiveStudent(id: string): Promise<Student> {
  const client = await db()
  await getStudentOrThrow(id)
  const [row] = await client
    .update(students)
    .set({ status: 'archived', deletedAt: new Date().toISOString(), updatedAt: new Date().toISOString() })
    .where(and(eq(students.id, id), activeStudent))
    .returning()
  if (!row) {
    throw smsNotFound('Student not found.')
  }
  return toJsonModel<Student>(row)
}

// ---------------------------------------------------------------------------
// Student exit lifecycle (requirements §16)
// ---------------------------------------------------------------------------

const EXIT_STATUS = {
  withdrawal: 'withdrawn',
  graduation: 'graduated',
  transfer_out: 'transferred',
  expulsion: 'withdrawn',
  other: 'withdrawn',
} as const

/**
 * Multi-step exit: records the reason/date, closes the active
 * enrolment, flips the student status and deactivates the linked login.
 * Historical enrolments, grades and invoices are untouched.
 */
export async function recordStudentExit(
  id: string,
  input: StudentExitCreate,
): Promise<Student> {
  const client = await db()
  const existing = await getStudentOrThrow(id)
  const now = new Date().toISOString()
  const [row] = await client
    .update(students)
    .set({
      status: EXIT_STATUS[input.reason],
      exitReason: input.reason,
      exitDate: input.exitDate,
      exitNotes: input.notes ?? null,
      updatedAt: now,
    })
    .where(and(eq(students.id, id), activeStudent))
    .returning()
  if (!row) throw smsNotFound('Student not found.')

  await client
    .update(studentEnrollments)
    .set({
      status: input.reason === 'graduation' ? 'completed' : 'withdrawn',
      updatedAt: now,
    })
    .where(
      and(
        eq(studentEnrollments.studentId, id),
        eq(studentEnrollments.status, 'active'),
      ),
    )

  if (existing.userId) {
    await client
      .update(users)
      .set({ isActive: false, updatedAt: now })
      .where(eq(users.id, existing.userId))
  }

  return toJsonModel<Student>(row)
}

/** Reverses an exit (e.g. a withdrawal recorded in error). */
export async function restoreStudent(id: string): Promise<Student> {
  const client = await db()
  const [row] = await client
    .update(students)
    .set({
      status: 'active',
      exitReason: null,
      exitDate: null,
      exitNotes: null,
      deletedAt: null,
      updatedAt: new Date().toISOString(),
    })
    .where(eq(students.id, id))
    .returning()
  if (!row) throw smsNotFound('Student not found.')
  if (row.userId) {
    await client
      .update(users)
      .set({ isActive: true, updatedAt: new Date().toISOString() })
      .where(eq(users.id, row.userId))
  }
  return toJsonModel<Student>(row)
}

// ---------------------------------------------------------------------------
// Parents
// ---------------------------------------------------------------------------

const activeParent = isNull(parents.deletedAt)

function parentReferenceError(e: unknown): void {
  if (isUniqueViolation(e)) {
    throw smsConflict('A guardian with this email already exists.')
  }
  if (isForeignKeyViolation(e)) {
    throw smsConflict('The family or staff record was not found.')
  }
}

export async function listParents(query: ParentListQuery) {
  const client = await db()
  const where: SQL[] = [activeParent]
  if (query.isActive !== undefined) {
    where.push(eq(parents.isActive, query.isActive))
  }
  if (query.search) {
    const pattern = likePattern(query.search)
    const searchExpr = or(
      like(parents.firstName, pattern),
      like(parents.lastName, pattern),
      like(parents.email, pattern),
      like(parents.phone, pattern),
    )
    if (searchExpr) {
      where.push(searchExpr)
    }
  }
  return smsPaginate<Parent>(client, {
    table: parents,
    where: and(...where),
    orderBy: [asc(parents.firstName), asc(parents.lastName)],
    page: query.page,
    perPage: query.perPage,
  })
}

export async function getParentOrThrow(id: string): Promise<Parent> {
  const client = await db()
  const [row] = await client
    .select()
    .from(parents)
    .where(and(eq(parents.id, id), activeParent))
    .limit(1)
  if (!row) {
    throw smsNotFound('Parent not found.')
  }
  return toJsonModel<Parent>(row)
}

export async function createParent(input: ParentCreate): Promise<Parent> {
  const client = await db()
  const values = { ...input }
  if (values.otherNames === '') {
    values.otherNames = undefined
  }
  try {
    const [row] = await client.insert(parents).values(values).returning()
    return toJsonModel<Parent>(row)
  } catch (e) {
    parentReferenceError(e)
    throw e
  }
}

export async function updateParent(
  id: string,
  input: ParentUpdate,
): Promise<Parent> {
  const client = await db()
  await getParentOrThrow(id)
  const values = { ...input, updatedAt: new Date().toISOString() }
  if (values.otherNames === '') {
    values.otherNames = undefined
  }
  let row: typeof parents.$inferSelect | undefined
  try {
    ;[row] = await client
      .update(parents)
      .set(values)
      .where(and(eq(parents.id, id), activeParent))
      .returning()
  } catch (e) {
    parentReferenceError(e)
    throw e
  }
  if (!row) {
    throw smsNotFound('Parent not found.')
  }
  return toJsonModel<Parent>(row)
}

export async function deactivateParent(id: string): Promise<Parent> {
  const client = await db()
  await getParentOrThrow(id)
  const [row] = await client
    .update(parents)
    .set({ isActive: false, deletedAt: new Date().toISOString(), updatedAt: new Date().toISOString() })
    .where(and(eq(parents.id, id), activeParent))
    .returning()
  if (!row) {
    throw smsNotFound('Parent not found.')
  }
  return toJsonModel<Parent>(row)
}

// ---------------------------------------------------------------------------
// Teachers
// ---------------------------------------------------------------------------

const activeTeacher = isNull(teachers.deletedAt)

export async function listTeachers(query: TeacherListQuery) {
  const client = await db()
  const where: SQL[] = [activeTeacher]
  if (query.isActive !== undefined) {
    where.push(eq(teachers.isActive, query.isActive))
  }
  if (query.search) {
    const pattern = likePattern(query.search)
    const searchExpr = or(
      like(teachers.firstName, pattern),
      like(teachers.lastName, pattern),
      like(teachers.staffNumber, pattern),
    )
    if (searchExpr) {
      where.push(searchExpr)
    }
  }
  return smsPaginate<Teacher>(client, {
    table: teachers,
    where: and(...where),
    orderBy: [asc(teachers.firstName), asc(teachers.lastName)],
    page: query.page,
    perPage: query.perPage,
  })
}

export async function getTeacherOrThrow(id: string): Promise<Teacher> {
  const client = await db()
  const [row] = await client
    .select()
    .from(teachers)
    .where(and(eq(teachers.id, id), activeTeacher))
    .limit(1)
  if (!row) {
    throw smsNotFound('Teacher not found.')
  }
  return toJsonModel<Teacher>(row)
}

/**
 * Creates the teacher and their staff register row in one batch, so every
 * teacher can be put on payroll, leave and contracts straight away.
 */
export async function createTeacher(input: TeacherCreate): Promise<Teacher> {
  const client = await db()
  const values = { ...input }
  if (values.otherNames === '') {
    values.otherNames = undefined
  }
  const id = crypto.randomUUID()
  const statements: D1BatchItem[] = [
    client
      .insert(teachers)
      .values({ ...values, id })
      .returning(),
    client
      .insert(staffProfiles)
      .values(registerRowForTeacher(id, values) as typeof staffProfiles.$inferInsert),
  ]
  try {
    const results = await runBatch(client, statements)
    const rows = results[0] as Array<typeof teachers.$inferSelect>
    return toJsonModel<Teacher>(rows[0]!)
  } catch (e) {
    if (isUniqueViolation(e)) {
      throw smsConflict('This staff number is already used by another staff member.')
    }
    throw e
  }
}

export async function updateTeacher(
  id: string,
  input: TeacherUpdate,
): Promise<Teacher> {
  const client = await db()
  const existing = await getTeacherOrThrow(id)
  const now = new Date().toISOString()
  const values = { ...input, updatedAt: now }
  if (values.otherNames === '') {
    values.otherNames = undefined
  }
  const [register] = await client
    .select({ id: staffProfiles.id })
    .from(staffProfiles)
    .where(eq(staffProfiles.teacherId, id))
    .limit(1)
  const shared = sharedFieldUpdate(values)
  const statements: D1BatchItem[] = [
    client
      .update(teachers)
      .set(values)
      .where(and(eq(teachers.id, id), activeTeacher))
      .returning(),
    register
      ? client
          .update(staffProfiles)
          .set({ ...shared, updatedAt: now } as Partial<typeof staffProfiles.$inferInsert>)
          .where(eq(staffProfiles.id, register.id))
      : client
          .insert(staffProfiles)
          .values(
            registerRowForTeacher(id, { ...existing, ...shared }) as typeof staffProfiles.$inferInsert,
          ),
  ]
  try {
    const results = await runBatch(client, statements)
    const [row] = results[0] as Array<typeof teachers.$inferSelect>
    if (!row) {
      throw smsNotFound('Teacher not found.')
    }
    return toJsonModel<Teacher>(row)
  } catch (e) {
    if (isUniqueViolation(e)) {
      throw smsConflict('This staff number is already used by another staff member.')
    }
    throw e
  }
}

export async function deactivateTeacher(id: string): Promise<Teacher> {
  const client = await db()
  await getTeacherOrThrow(id)
  const now = new Date().toISOString()
  const results = await runBatch(client, [
    client
      .update(teachers)
      .set({ isActive: false, deletedAt: now, updatedAt: now })
      .where(and(eq(teachers.id, id), activeTeacher))
      .returning(),
    client
      .update(staffProfiles)
      .set({ isActive: false, deletedAt: now, updatedAt: now })
      .where(and(eq(staffProfiles.teacherId, id), isNull(staffProfiles.deletedAt))),
  ])
  const [row] = results[0] as Array<typeof teachers.$inferSelect>
  if (!row) {
    throw smsNotFound('Teacher not found.')
  }
  return toJsonModel<Teacher>(row)
}

// ---------------------------------------------------------------------------
// Staff register (every staff member; teaching rows link to a teacher)
// ---------------------------------------------------------------------------

const activeStaff = isNull(staffProfiles.deletedAt)

export async function listStaff(query: StaffListQuery) {
  const client = await db()
  const where: SQL[] = [activeStaff]
  if (query.isActive !== undefined) {
    where.push(eq(staffProfiles.isActive, query.isActive))
  }
  if (query.staffCategory) {
    where.push(eq(staffProfiles.staffCategory, query.staffCategory))
  }
  if (query.search) {
    const pattern = likePattern(query.search)
    const searchExpr = or(
      like(staffProfiles.firstName, pattern),
      like(staffProfiles.lastName, pattern),
      like(staffProfiles.staffNumber, pattern),
      like(staffProfiles.phone, pattern),
    )
    if (searchExpr) {
      where.push(searchExpr)
    }
  }
  return smsPaginate<StaffProfile>(client, {
    table: staffProfiles,
    where: and(...where),
    orderBy: [asc(staffProfiles.firstName), asc(staffProfiles.lastName)],
    page: query.page,
    perPage: query.perPage,
  })
}

export async function getStaffOrThrow(id: string): Promise<StaffProfile> {
  const client = await db()
  const [row] = await client
    .select()
    .from(staffProfiles)
    .where(and(eq(staffProfiles.id, id), activeStaff))
    .limit(1)
  if (!row) {
    throw smsNotFound('Staff member not found.')
  }
  return toJsonModel<StaffProfile>(row)
}

/**
 * Creates a non-teaching register row. Teaching staff are created from the
 * Teachers page, which makes their register row at the same time.
 */
export async function createStaff(input: StaffCreate): Promise<StaffProfile> {
  const client = await db()
  const values = { ...input, staffCategory: 'non_teaching' as const }
  if (values.otherNames === '') {
    values.otherNames = undefined
  }
  try {
    const [row] = await client.insert(staffProfiles).values(values).returning()
    return toJsonModel<StaffProfile>(row)
  } catch (e) {
    if (isUniqueViolation(e)) {
      throw smsConflict('This staff number is already used by another staff member.')
    }
    throw e
  }
}

export async function updateStaff(
  id: string,
  input: StaffUpdate,
): Promise<StaffProfile> {
  const client = await db()
  const existing = await getStaffOrThrow(id)
  const now = new Date().toISOString()
  const values = { ...input, updatedAt: now }
  if (values.otherNames === '') {
    values.otherNames = undefined
  }
  if (values.isActive === false && !canDeactivateFromRegister(existing)) {
    throw smsFieldError('isActive', 'Deactivate a teacher from the Teachers page.')
  }
  // A teaching row keeps its teacher record in step.
  const shared = existing.teacherId ? sharedFieldUpdate(values) : {}
  const statements: D1BatchItem[] = [
    client
      .update(staffProfiles)
      .set(values)
      .where(and(eq(staffProfiles.id, id), activeStaff))
      .returning(),
    ...(existing.teacherId && Object.keys(shared).length > 0
      ? [
          client
            .update(teachers)
            .set({ ...shared, updatedAt: now } as Partial<typeof teachers.$inferInsert>)
            .where(eq(teachers.id, existing.teacherId)),
        ]
      : []),
  ]
  try {
    const results = await runBatch(client, statements)
    const [row] = results[0] as Array<typeof staffProfiles.$inferSelect>
    if (!row) {
      throw smsNotFound('Staff member not found.')
    }
    return toJsonModel<StaffProfile>(row)
  } catch (e) {
    if (isUniqueViolation(e)) {
      throw smsConflict('This staff number is already used by another staff member.')
    }
    throw e
  }
}

export async function deactivateStaff(id: string): Promise<StaffProfile> {
  const client = await db()
  const existing = await getStaffOrThrow(id)
  if (!canDeactivateFromRegister(existing)) {
    throw smsConflict('This is a teacher. Deactivate them from the Teachers page.')
  }
  const [row] = await client
    .update(staffProfiles)
    .set({ isActive: false, deletedAt: new Date().toISOString(), updatedAt: new Date().toISOString() })
    .where(and(eq(staffProfiles.id, id), activeStaff))
    .returning()
  if (!row) {
    throw smsNotFound('Staff member not found.')
  }
  return toJsonModel<StaffProfile>(row)
}

// ---------------------------------------------------------------------------
// Student <-> Parent links
// ---------------------------------------------------------------------------

export async function listStudentParents(
  studentId: string,
): Promise<StudentParentDetail[]> {
  const client = await db()
  await getStudentOrThrow(studentId)
  const rows = await client
    .select({
      studentId: studentParents.studentId,
      parentId: studentParents.parentId,
      relationship: studentParents.relationship,
      isPrimary: studentParents.isPrimary,
      isEmergencyContact: studentParents.isEmergencyContact,
      createdAt: studentParents.createdAt,
      parent: parents,
    })
    .from(studentParents)
    .innerJoin(parents, eq(studentParents.parentId, parents.id))
    .where(eq(studentParents.studentId, studentId))
    .orderBy(desc(studentParents.isPrimary), asc(parents.lastName))
  return toJsonList<StudentParentDetail>(rows)
}

export async function listParentChildren(
  parentId: string,
): Promise<ParentChildDetail[]> {
  const client = await db()
  await getParentOrThrow(parentId)
  const rows = await client
    .select({
      studentId: studentParents.studentId,
      parentId: studentParents.parentId,
      relationship: studentParents.relationship,
      isPrimary: studentParents.isPrimary,
      isEmergencyContact: studentParents.isEmergencyContact,
      createdAt: studentParents.createdAt,
      student: students,
    })
    .from(studentParents)
    .innerJoin(students, eq(studentParents.studentId, students.id))
    .where(eq(studentParents.parentId, parentId))
    .orderBy(asc(students.lastName))
  return toJsonList<ParentChildDetail>(rows)
}

export async function addStudentParent(
  studentId: string,
  input: StudentParentBody,
): Promise<StudentParentRow> {
  const client = await db()
  await getStudentOrThrow(studentId)
  await getParentOrThrow(input.parentId)
  const [existing] = await client
    .select({ marker: sql`1` })
    .from(studentParents)
    .where(
      and(
        eq(studentParents.studentId, studentId),
        eq(studentParents.parentId, input.parentId),
      ),
    )
    .limit(1)
  if (existing) {
    throw smsConflict('This parent is already linked to the student.')
  }
  const [row] = await client
    .insert(studentParents)
    .values({
      studentId,
      parentId: input.parentId,
      relationship: input.relationship,
      isPrimary: input.isPrimary ?? false,
      isEmergencyContact: input.isEmergencyContact ?? false,
    })
    .returning()
  return toJsonModel<StudentParentRow>(row)
}

export async function updateStudentParent(
  studentId: string,
  parentId: string,
  input: StudentParentUpdate,
): Promise<StudentParentRow> {
  const client = await db()
  const [row] = await client
    .update(studentParents)
    .set({ ...input })
    .where(
      and(
        eq(studentParents.studentId, studentId),
        eq(studentParents.parentId, parentId),
      ),
    )
    .returning()
  if (!row) {
    throw smsNotFound('Student-parent link not found.')
  }
  return toJsonModel<StudentParentRow>(row)
}

export async function removeStudentParent(
  studentId: string,
  parentId: string,
): Promise<void> {
  const client = await db()
  const [row] = await client
    .delete(studentParents)
    .where(
      and(
        eq(studentParents.studentId, studentId),
        eq(studentParents.parentId, parentId),
      ),
    )
    .returning({ parentId: studentParents.parentId })
  if (!row) {
    throw smsNotFound('Student-parent link not found.')
  }
}

// ---------------------------------------------------------------------------
// Student enrollments
// ---------------------------------------------------------------------------

const enrollmentDetailSelect = {
  id: studentEnrollments.id,
  studentId: studentEnrollments.studentId,
  sessionId: studentEnrollments.sessionId,
  termId: studentEnrollments.termId,
  classId: studentEnrollments.classId,
  sectionId: studentEnrollments.sectionId,
  rollNumber: studentEnrollments.rollNumber,
  enrollmentDate: studentEnrollments.enrollmentDate,
  status: studentEnrollments.status,
  notes: studentEnrollments.notes,
  createdAt: studentEnrollments.createdAt,
  updatedAt: studentEnrollments.updatedAt,
  studentName: sql<string>`trim(${students.firstName} || ' ' || ${students.lastName})`,
  className: classes.name,
  sectionName: sections.name,
  sessionName: academicSessions.name,
  termName: terms.name,
}

function enrollmentDetailQuery(client: SmsDb) {
  return client
    .select(enrollmentDetailSelect)
    .from(studentEnrollments)
    .innerJoin(
      students,
      eq(studentEnrollments.studentId, students.id),
    )
    .innerJoin(
      academicSessions,
      eq(studentEnrollments.sessionId, academicSessions.id),
    )
    .leftJoin(terms, eq(studentEnrollments.termId, terms.id))
    .innerJoin(classes, eq(studentEnrollments.classId, classes.id))
    .leftJoin(sections, eq(studentEnrollments.sectionId, sections.id))
}

export async function listEnrollments(query: EnrollmentListQuery) {
  const client = await db()
  const where: SQL[] = []
  if (query.studentId) {
    where.push(eq(studentEnrollments.studentId, query.studentId))
  }
  if (query.sessionId) {
    where.push(eq(studentEnrollments.sessionId, query.sessionId))
  }
  if (query.classId) {
    where.push(eq(studentEnrollments.classId, query.classId))
  }
  if (query.sectionId) {
    where.push(eq(studentEnrollments.sectionId, query.sectionId))
  }
  if (query.status) {
    where.push(eq(studentEnrollments.status, query.status))
  }
  const rows = await enrollmentDetailQuery(client)
    .where(where.length ? and(...where) : undefined)
    .orderBy(desc(studentEnrollments.enrollmentDate))
  return {
    data: toJsonList<StudentEnrollmentDetail>(rows),
    total: rows.length,
  }
}

export async function getStudentProfile(
  studentId: string,
): Promise<StudentProfileDetail> {
  const student = await getStudentOrThrow(studentId)
  const client = await db()
  const [enrollmentRows, guardians] = await Promise.all([
    enrollmentDetailQuery(client)
      .where(eq(studentEnrollments.studentId, studentId))
      .orderBy(
        desc(studentEnrollments.enrollmentDate),
        desc(studentEnrollments.createdAt),
      ),
    listStudentParents(studentId),
  ])
  return {
    student,
    enrollments: toJsonList<StudentEnrollmentDetail>(enrollmentRows),
    guardians,
  }
}

export async function getEnrollmentOrThrow(
  id: string,
): Promise<StudentEnrollmentDetail> {
  const client = await db()
  const [row] = await enrollmentDetailQuery(client).where(
    eq(studentEnrollments.id, id),
  )
  if (!row) {
    throw smsNotFound('Enrollment not found.')
  }
  return toJsonModel<StudentEnrollmentDetail>(row)
}

export async function createEnrollment(
  input: EnrollmentCreate,
): Promise<StudentEnrollmentDetail> {
  const client = await db()

  await getStudentOrThrow(input.studentId)

  const [session] = await client
    .select({ id: academicSessions.id })
    .from(academicSessions)
    .where(eq(academicSessions.id, input.sessionId))
    .limit(1)
  if (!session) {
    throw smsFieldError('sessionId', 'Academic session not found.')
  }

  if (input.termId) {
    const [term] = await client
      .select({ id: terms.id, sessionId: terms.sessionId })
      .from(terms)
      .where(eq(terms.id, input.termId))
      .limit(1)
    if (!term) {
      throw smsFieldError('termId', 'Term not found.')
    }
    if (term.sessionId !== input.sessionId) {
      throw smsFieldError('termId', 'Term does not belong to the session.')
    }
  }

  const [klass] = await client
    .select({ id: classes.id })
    .from(classes)
    .where(eq(classes.id, input.classId))
    .limit(1)
  if (!klass) {
    throw smsFieldError('classId', 'Class not found.')
  }

  if (input.sectionId) {
    const [section] = await client
      .select({ classId: sections.classId })
      .from(sections)
      .where(eq(sections.id, input.sectionId))
      .limit(1)
    if (!section) {
      throw smsFieldError('sectionId', 'Section not found.')
    }
    if (section.classId !== input.classId) {
      throw smsFieldError('sectionId', 'Section does not belong to the class.')
    }
  }

  try {
    const [created] = await client
      .insert(studentEnrollments)
      .values({
        studentId: input.studentId,
        sessionId: input.sessionId,
        termId: input.termId ?? null,
        classId: input.classId,
        sectionId: input.sectionId ?? null,
        rollNumber: input.rollNumber ?? null,
        enrollmentDate: input.enrollmentDate,
        status: input.status ?? 'active',
        notes: input.notes ?? null,
      })
      .returning({ id: studentEnrollments.id })
    const [detail] = await enrollmentDetailQuery(client).where(
      eq(studentEnrollments.id, created!.id),
    )
    if (!detail) {
      throw smsNotFound('Created enrollment not found.')
    }
    return toJsonModel<StudentEnrollmentDetail>(detail)
  } catch (e) {
    if (isUniqueViolation(e)) {
      throw smsConflict(
        'Student is already enrolled in this session/term/class/section.',
      )
    }
    if (isForeignKeyViolation(e)) {
      throw smsFieldError('classId', 'Class not found.')
    }
    throw e
  }
}

export async function updateEnrollment(
  id: string,
  input: EnrollmentUpdate,
): Promise<StudentEnrollmentDetail> {
  const client = await db()
  await getEnrollmentOrThrow(id)

  if (input.sectionId && input.classId) {
    const [section] = await client
      .select({ classId: sections.classId })
      .from(sections)
      .where(eq(sections.id, input.sectionId))
      .limit(1)
    if (!section || section.classId !== input.classId) {
      throw smsFieldError('sectionId', 'Section does not belong to the class.')
    }
  }

  try {
    const [updated] = await client
      .update(studentEnrollments)
      .set({
        ...input,
        sectionId: input.sectionId ?? null,
        rollNumber: input.rollNumber ?? null,
        notes: input.notes ?? null,
        updatedAt: new Date().toISOString(),
      })
      .where(eq(studentEnrollments.id, id))
      .returning({ id: studentEnrollments.id })
    if (!updated) {
      throw smsNotFound('Enrollment not found.')
    }
    return getEnrollmentOrThrow(id)
  } catch (e) {
    if (isUniqueViolation(e)) {
      throw smsConflict(
        'Student is already enrolled in this session/term/class/section.',
      )
    }
    throw e
  }
}

export async function removeEnrollment(id: string): Promise<void> {
  const client = await db()
  const [row] = await client
    .delete(studentEnrollments)
    .where(eq(studentEnrollments.id, id))
    .returning({ id: studentEnrollments.id })
  if (!row) {
    throw smsNotFound('Enrollment not found.')
  }
}
