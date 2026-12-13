/**
 * People tables.
 *
 * students, parents, teachers, staff_profiles, student_parents.
 *
 * Each person profile may optionally link to a `users` row for login.
 * Historical identity records are never deleted merely because a
 * student leaves (README lifecycle rule).
 */
import {
  sqliteTable,
  text,
  integer,
  uniqueIndex,
  index,
  primaryKey,
} from 'drizzle-orm/sqlite-core'
import { users } from './core'
import { classes, sections } from './academics'
import { campuses, departments } from './campus'
import {
  studentStatusEnum,
  genderEnum,
  studentEntryTypeEnum,
  studentExitReasonEnum,
  staffGatePersonTypeEnum,
  staffLeaveTypeEnum,
  staffLeaveStatusEnum,
} from './enums'

// ---------------------------------------------------------------------------
// Students
// ---------------------------------------------------------------------------
export const students = sqliteTable(
  'students',
  {
    id: text('id')
      .primaryKey()
      .$defaultFn(() => crypto.randomUUID()),
    userId: text('user_id').references(() => users.id, {
      onDelete: 'set null',
    }),
    campusId: text('campus_id').references(() => campuses.id, {
      onDelete: 'restrict',
    }),
    admissionNumber: text('admission_number').notNull(),
    firstName: text('first_name').notNull(),
    lastName: text('last_name').notNull(),
    otherNames: text('other_names'),
    gender: genderEnum('gender'),
    dateOfBirth: text('date_of_birth'),
    bloodGroup: text('blood_group'),
    nationality: text('nationality'),
    religion: text('religion'),
    address: text('address'),
    photoUrl: text('photo_url'),
    status: studentStatusEnum('status').default('applicant').notNull(),
    // Current placement is a convenience only. Historical enrollment
    // must always be read from student_enrollments (README §13).
    currentClassId: text('current_class_id').references(() => classes.id),
    currentSectionId: text('current_section_id').references(
      () => sections.id,
    ),
    enrolledAt: text('enrolled_at'),
    // Set when an offer is accepted (student exists but is not yet placed).
    admittedAt: text('admitted_at'),
    // Entry / exit lifecycle (requirements §16). Status changes are
    // auditable; exit details are retained for alumni and compliance.
    entryType: studentEntryTypeEnum('entry_type').default('new').notNull(),
    exitReason: studentExitReasonEnum('exit_reason'),
    exitDate: text('exit_date'),
    exitNotes: text('exit_notes'),
    createdAt: text('created_at')
      .$defaultFn(() => new Date().toISOString())
      .notNull(),
    updatedAt: text('updated_at')
      .$defaultFn(() => new Date().toISOString())
      .notNull(),
    deletedAt: text('deleted_at'),
  },
  (t) => ({
    admissionIdx: uniqueIndex('students_admission_no_idx').on(
      t.admissionNumber,
    ),
    userIdx: index('students_user_idx').on(t.userId),
    statusIdx: index('students_status_idx').on(t.status),
  }),
)

// ---------------------------------------------------------------------------
// Parents / guardians
// ---------------------------------------------------------------------------
export const parents = sqliteTable(
  'parents',
  {
    id: text('id')
      .primaryKey()
      .$defaultFn(() => crypto.randomUUID()),
    userId: text('user_id').references(() => users.id, {
      onDelete: 'set null',
    }),
    campusId: text('campus_id').references(() => campuses.id, {
      onDelete: 'restrict',
    }),
    firstName: text('first_name').notNull(),
    lastName: text('last_name').notNull(),
    otherNames: text('other_names'),
    email: text('email'),
    phone: text('phone'),
    gender: genderEnum('gender'),
    occupation: text('occupation'),
    address: text('address'),
    photoUrl: text('photo_url'),
    isActive: integer('is_active', { mode: 'boolean' })
      .default(true)
      .notNull(),
    createdAt: text('created_at')
      .$defaultFn(() => new Date().toISOString())
      .notNull(),
    updatedAt: text('updated_at')
      .$defaultFn(() => new Date().toISOString())
      .notNull(),
    deletedAt: text('deleted_at'),
  },
  (t) => ({
    userIdx: index('parents_user_idx').on(t.userId),
    emailIdx: uniqueIndex('parents_email_idx').on(t.email),
  }),
)

// ---------------------------------------------------------------------------
// Teachers
// ---------------------------------------------------------------------------
export const teachers = sqliteTable(
  'teachers',
  {
    id: text('id')
      .primaryKey()
      .$defaultFn(() => crypto.randomUUID()),
    userId: text('user_id').references(() => users.id, {
      onDelete: 'set null',
    }),
    campusId: text('campus_id').references(() => campuses.id, {
      onDelete: 'restrict',
    }),
    staffNumber: text('staff_number').notNull(),
    firstName: text('first_name').notNull(),
    lastName: text('last_name').notNull(),
    otherNames: text('other_names'),
    email: text('email'),
    phone: text('phone'),
    gender: genderEnum('gender'),
    qualification: text('qualification'),
    specialization: text('specialization'),
    address: text('address'),
    photoUrl: text('photo_url'),
    hiredAt: text('hired_at'),
    isActive: integer('is_active', { mode: 'boolean' })
      .default(true)
      .notNull(),
    createdAt: text('created_at')
      .$defaultFn(() => new Date().toISOString())
      .notNull(),
    updatedAt: text('updated_at')
      .$defaultFn(() => new Date().toISOString())
      .notNull(),
    deletedAt: text('deleted_at'),
  },
  (t) => ({
    staffIdx: uniqueIndex('teachers_staff_no_idx').on(t.staffNumber),
    userIdx: index('teachers_user_idx').on(t.userId),
  }),
)

// ---------------------------------------------------------------------------
// Staff profiles (non-teaching staff)
// ---------------------------------------------------------------------------
export const staffProfiles = sqliteTable(
  'staff_profiles',
  {
    id: text('id')
      .primaryKey()
      .$defaultFn(() => crypto.randomUUID()),
    userId: text('user_id').references(() => users.id, {
      onDelete: 'set null',
    }),
    campusId: text('campus_id').references(() => campuses.id, {
      onDelete: 'restrict',
    }),
    departmentId: text('department_id').references(() => departments.id, {
      onDelete: 'set null',
    }),
    staffNumber: text('staff_number').notNull(),
    firstName: text('first_name').notNull(),
    lastName: text('last_name').notNull(),
    otherNames: text('other_names'),
    jobTitle: text('job_title'),
    department: text('department'),
    email: text('email'),
    phone: text('phone'),
    gender: genderEnum('gender'),
    hiredAt: text('hired_at'),
    isActive: integer('is_active', { mode: 'boolean' })
      .default(true)
      .notNull(),
    createdAt: text('created_at')
      .$defaultFn(() => new Date().toISOString())
      .notNull(),
    updatedAt: text('updated_at')
      .$defaultFn(() => new Date().toISOString())
      .notNull(),
    deletedAt: text('deleted_at'),
  },
  (t) => ({
    staffIdx: uniqueIndex('staff_profiles_staff_no_idx').on(t.staffNumber),
  }),
)

// ---------------------------------------------------------------------------
// Student <-> Parent (guardian relationship)
// ---------------------------------------------------------------------------
export const studentParents = sqliteTable(
  'student_parents',
  {
    studentId: text('student_id')
      .notNull()
      .references(() => students.id, { onDelete: 'cascade' }),
    parentId: text('parent_id')
      .notNull()
      .references(() => parents.id, { onDelete: 'cascade' }),
    relationship: text('relationship').notNull(), // father/mother/guardian/etc.
    isPrimary: integer('is_primary', { mode: 'boolean' })
      .default(false)
      .notNull(),
    isEmergencyContact: integer('is_emergency_contact', {
      mode: 'boolean',
    })
      .default(false)
      .notNull(),
    // Phase 2 per-link guardian permissions and active window. One
    // account may have several children with different visibility.
    canViewAcademic: integer('can_view_academic', { mode: 'boolean' })
      .default(true)
      .notNull(),
    canViewFinance: integer('can_view_finance', { mode: 'boolean' })
      .default(true)
      .notNull(),
    canViewMedical: integer('can_view_medical', { mode: 'boolean' })
      .default(false)
      .notNull(),
    canPickup: integer('can_pickup', { mode: 'boolean' })
      .default(false)
      .notNull(),
    canReceiveNotifications: integer('can_receive_notifications', {
      mode: 'boolean',
    })
      .default(true)
      .notNull(),
    activeFrom: text('active_from'),
    activeTo: text('active_to'),
    createdAt: text('created_at')
      .$defaultFn(() => new Date().toISOString())
      .notNull(),
  },
  (t) => ({
    pk: primaryKey({ columns: [t.studentId, t.parentId] }),
    parentIdx: index('student_parents_parent_idx').on(t.parentId),
  }),
)

// ---------------------------------------------------------------------------
// Staff leave requests (requirements §6 / §17)
//
// Both teachers and non-teaching staff request leave; an administrator
// approves or rejects. Approved leave feeds the gate/work-hours
// reconciliation so approved absence is never counted as lateness.
// ---------------------------------------------------------------------------
export const staffLeaveRequests = sqliteTable(
  'staff_leave_requests',
  {
    id: text('id')
      .primaryKey()
      .$defaultFn(() => crypto.randomUUID()),
    personType: staffGatePersonTypeEnum('person_type').notNull(),
    teacherId: text('teacher_id').references(() => teachers.id, {
      onDelete: 'cascade',
    }),
    staffProfileId: text('staff_profile_id').references(
      () => staffProfiles.id,
      { onDelete: 'cascade' },
    ),
    requestedById: text('requested_by_id').references(() => users.id, {
      onDelete: 'set null',
    }),
    leaveType: staffLeaveTypeEnum('leave_type').default('annual').notNull(),
    startDate: text('start_date').notNull(),
    endDate: text('end_date').notNull(),
    days: integer('days').notNull(),
    reason: text('reason').notNull(),
    status: staffLeaveStatusEnum('status').default('pending').notNull(),
    decidedById: text('decided_by_id').references(() => users.id, {
      onDelete: 'set null',
    }),
    decidedAt: text('decided_at'),
    decisionNotes: text('decision_notes'),
    createdAt: text('created_at')
      .$defaultFn(() => new Date().toISOString())
      .notNull(),
    updatedAt: text('updated_at')
      .$defaultFn(() => new Date().toISOString())
      .notNull(),
  },
  (t) => ({
    statusIdx: index('staff_leave_status_idx').on(t.status),
    rangeIdx: index('staff_leave_range_idx').on(t.startDate, t.endDate),
    teacherIdx: index('staff_leave_teacher_idx').on(t.teacherId),
    staffIdx: index('staff_leave_staff_idx').on(t.staffProfileId),
  }),
)
