/**
 * People tables.
 *
 * families, students, parents, teachers, staff_profiles, student_parents,
 * plus the one-to-one sensitive tables student_health_profiles and
 * staff_hr_records (kept apart so directory queries never return them).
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
  type AnySQLiteColumn,
} from 'drizzle-orm/sqlite-core'
import { sql } from 'drizzle-orm'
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
// Families (households)
//
// Groups siblings and their guardians so the school can send one combined
// bill per family. A pupil or guardian belongs to at most one family.
// ---------------------------------------------------------------------------
export const families = sqliteTable(
  'families',
  {
    id: text('id')
      .primaryKey()
      .$defaultFn(() => crypto.randomUUID()),
    familyNumber: text('family_number').notNull(),
    name: text('name').notNull(),
    address: text('address'),
    // Guardian who receives the fee bill; null means every guardian.
    billingParentId: text('billing_parent_id').references(
      (): AnySQLiteColumn => parents.id,
      { onDelete: 'set null' },
    ),
    preferredChannel: text('preferred_channel', {
      enum: ['whatsapp', 'sms', 'call', 'email'],
    }),
    preferredLanguage: text('preferred_language'),
    custodyOrder: integer('custody_order', { mode: 'boolean' })
      .default(false)
      .notNull(),
    custodyNotes: text('custody_notes'),
    messagingConsent: integer('messaging_consent', { mode: 'boolean' })
      .default(false)
      .notNull(),
    feePolicyAcceptedAt: text('fee_policy_accepted_at'),
    notes: text('notes'),
    createdAt: text('created_at')
      .$defaultFn(() => new Date().toISOString())
      .notNull(),
    updatedAt: text('updated_at')
      .$defaultFn(() => new Date().toISOString())
      .notNull(),
    deletedAt: text('deleted_at'),
  },
  (t) => ({
    numberIdx: uniqueIndex('families_number_idx').on(t.familyNumber),
    nameIdx: index('families_name_idx').on(t.name),
  }),
)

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
    // Registration form fields (Phase 2).
    familyId: text('family_id').references(() => families.id, {
      onDelete: 'set null',
    }),
    stateOfOrigin: text('state_of_origin'),
    lga: text('lga'),
    homeLanguages: text('home_languages'),
    nin: text('nin'),
    previousSchool: text('previous_school'),
    previousClass: text('previous_class'),
    reasonForLeaving: text('reason_for_leaving'),
    // Crèche to Primary 3: the guardian manages the pupil's portal.
    portalManagedByParent: integer('portal_managed_by_parent', {
      mode: 'boolean',
    })
      .default(false)
      .notNull(),
    consentPhoto: integer('consent_photo', { mode: 'boolean' })
      .default(false)
      .notNull(),
    consentExcursion: integer('consent_excursion', { mode: 'boolean' })
      .default(false)
      .notNull(),
    consentEmergencyTreatment: integer('consent_emergency_treatment', {
      mode: 'boolean',
    })
      .default(false)
      .notNull(),
    consentsRecordedAt: text('consents_recorded_at'),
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
    familyIdx: index('students_family_idx').on(t.familyId),
  }),
)

// ---------------------------------------------------------------------------
// Student health profile (one per pupil; students.health.* permissions)
// ---------------------------------------------------------------------------
export const studentHealthProfiles = sqliteTable('student_health_profiles', {
  studentId: text('student_id')
    .primaryKey()
    .references(() => students.id, { onDelete: 'cascade' }),
  genotype: text('genotype'),
  allergies: text('allergies'),
  medicalConditions: text('medical_conditions'),
  medication: text('medication'),
  specialNeeds: text('special_needs'),
  immunisationsUpToDate: integer('immunisations_up_to_date', {
    mode: 'boolean',
  }),
  doctorName: text('doctor_name'),
  doctorPhone: text('doctor_phone'),
  notes: text('notes'),
  updatedById: text('updated_by_id').references(() => users.id, {
    onDelete: 'set null',
  }),
  createdAt: text('created_at')
    .$defaultFn(() => new Date().toISOString())
    .notNull(),
  updatedAt: text('updated_at')
    .$defaultFn(() => new Date().toISOString())
    .notNull(),
})

// ---------------------------------------------------------------------------
// Emergency contacts who are not the pupil's registered guardians
// ---------------------------------------------------------------------------
export const studentEmergencyContacts = sqliteTable(
  'student_emergency_contacts',
  {
    id: text('id')
      .primaryKey()
      .$defaultFn(() => crypto.randomUUID()),
    studentId: text('student_id')
      .notNull()
      .references(() => students.id, { onDelete: 'cascade' }),
    name: text('name').notNull(),
    relationship: text('relationship').notNull(),
    phone: text('phone').notNull(),
    canCollect: integer('can_collect', { mode: 'boolean' })
      .default(false)
      .notNull(),
    sortOrder: integer('sort_order').default(0).notNull(),
    createdAt: text('created_at')
      .$defaultFn(() => new Date().toISOString())
      .notNull(),
    updatedAt: text('updated_at')
      .$defaultFn(() => new Date().toISOString())
      .notNull(),
  },
  (t) => ({
    studentIdx: index('student_emergency_contacts_student_idx').on(
      t.studentId,
      t.sortOrder,
    ),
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
    // Registration form fields (Phase 2).
    familyId: text('family_id').references(
      (): AnySQLiteColumn => families.id,
      { onDelete: 'set null' },
    ),
    title: text('title'),
    whatsappPhone: text('whatsapp_phone'),
    employer: text('employer'),
    employerAddress: text('employer_address'),
    // Set when the guardian also works at the school.
    staffProfileId: text('staff_profile_id').references(
      (): AnySQLiteColumn => staffProfiles.id,
      { onDelete: 'set null' },
    ),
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
    familyIdx: index('parents_family_idx').on(t.familyId),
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
// Staff profiles: the employee register for every staff member.
//
// Teaching staff also have a `teachers` row (class and subject work); the
// register row links to it through `teacherId`. Payroll, salaries and
// payslips point here, so every staff member is payable.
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
    staffCategory: text('staff_category', {
      enum: ['teaching', 'non_teaching'],
    })
      .default('non_teaching')
      .notNull(),
    teacherId: text('teacher_id').references(() => teachers.id, {
      onDelete: 'set null',
    }),
    title: text('title'),
    address: text('address'),
    whatsappPhone: text('whatsapp_phone'),
    employmentType: text('employment_type', {
      enum: ['full_time', 'part_time', 'contract'],
    }),
    qualification: text('qualification'),
    trcnNumber: text('trcn_number'),
    previousEmployer: text('previous_employer'),
    yearsExperience: integer('years_experience'),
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
    categoryIdx: index('staff_profiles_category_idx').on(t.staffCategory),
    teacherIdx: uniqueIndex('staff_profiles_teacher_idx')
      .on(t.teacherId)
      .where(sql`${t.teacherId} IS NOT NULL`),
  }),
)

// ---------------------------------------------------------------------------
// Staff HR record (one per register row; staff.hr_records.* permissions)
//
// Identity, bank, tax, pension, next of kin and guarantor details. Kept
// out of staff_profiles so staff directory queries never return them.
// ---------------------------------------------------------------------------
export const staffHrRecords = sqliteTable('staff_hr_records', {
  staffProfileId: text('staff_profile_id')
    .primaryKey()
    .references(() => staffProfiles.id, { onDelete: 'cascade' }),
  dateOfBirth: text('date_of_birth'),
  maritalStatus: text('marital_status'),
  stateOfOrigin: text('state_of_origin'),
  lga: text('lga'),
  nin: text('nin'),
  bankName: text('bank_name'),
  bankAccountName: text('bank_account_name'),
  bankAccountNumber: text('bank_account_number'),
  tin: text('tin'),
  pensionPfa: text('pension_pfa'),
  pensionRsaPin: text('pension_rsa_pin'),
  nextOfKinName: text('next_of_kin_name'),
  nextOfKinRelationship: text('next_of_kin_relationship'),
  nextOfKinPhone: text('next_of_kin_phone'),
  nextOfKinAddress: text('next_of_kin_address'),
  guarantorName: text('guarantor_name'),
  guarantorPhone: text('guarantor_phone'),
  guarantorAddress: text('guarantor_address'),
  bloodGroup: text('blood_group'),
  genotype: text('genotype'),
  medicalNotes: text('medical_notes'),
  updatedById: text('updated_by_id').references(() => users.id, {
    onDelete: 'set null',
  }),
  createdAt: text('created_at')
    .$defaultFn(() => new Date().toISOString())
    .notNull(),
  updatedAt: text('updated_at')
    .$defaultFn(() => new Date().toISOString())
    .notNull(),
})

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
