/**
 * People + enrollment validation schemas (README §14, Phase 4).
 *
 * Covers students, parents, teachers, staff profiles, student-parent
 * guardian links and student enrollment records. Slugs are not used
 * for people; uniqueness comes from admission/staff numbers (school
 * policy, never hard-coded here). `userId` links a profile to a login
 * account when one exists.
 */
import { z } from 'zod'
import {
  booleanParamSchema,
  dateStringSchema,
  paginationQuerySchema,
  uuidSchema,
} from './common'

// Shared enum sets (mirrors database/schema/enums.ts).
const STUDENT_STATUSES = [
  'applicant',
  'admitted',
  'enrolled',
  'active',
  'graduated',
  'transferred',
  'withdrawn',
  'archived',
] as const

const ENROLLMENT_STATUSES = [
  'active',
  'completed',
  'promoted',
  'repeated',
  'withdrawn',
] as const

const GENDERS = ['male', 'female', 'other'] as const

// Optional text that an edit may clear: '' and null both store NULL.
function clearableText(max: number) {
  return z.preprocess(
    (v) => (typeof v === 'string' && v.trim() === '' ? null : v),
    z.string().trim().max(max).nullable().optional(),
  )
}

// National Identification Number: 11 digits.
export const ninSchema = z.preprocess(
  (v) => (typeof v === 'string' && v.trim() === '' ? null : v),
  z
    .string()
    .trim()
    .regex(/^\d{11}$/, 'NIN must be 11 digits')
    .nullable()
    .optional(),
)

export const STAFF_CATEGORIES = ['teaching', 'non_teaching'] as const
export const EMPLOYMENT_TYPES = ['full_time', 'part_time', 'contract'] as const

// ---------------------------------------------------------------------------
// Students
// ---------------------------------------------------------------------------
const studentBaseSchema = z.object({
  admissionNumber: z.string().trim().min(1).max(50),
  firstName: z.string().trim().min(1).max(150),
  lastName: z.string().trim().min(1).max(150),
  otherNames: z.string().trim().max(150).optional(),
  gender: z.enum(GENDERS).optional(),
  dateOfBirth: dateStringSchema.optional(),
  bloodGroup: z.string().trim().max(10).optional(),
  nationality: z.string().trim().max(100).optional(),
  religion: z.string().trim().max(100).optional(),
  address: z.string().trim().max(2000).optional(),
  photoUrl: z.string().trim().max(1000).optional(),
  status: z.enum(STUDENT_STATUSES).optional(),
  currentClassId: uuidSchema.optional(),
  currentSectionId: uuidSchema.optional(),
  enrolledAt: dateStringSchema.optional(),
  // Entry type (requirements §16): transfer-in, returning and sibling
  // enrolments follow the same record but are reported distinctly.
  entryType: z
    .enum(['new', 'transfer_in', 'returning', 'sibling', 'scholarship'])
    .optional(),
  // Optional link to an existing login account (students.view portal).
  userId: uuidSchema.nullable().optional(),
  // Registration form fields (Phase 2).
  familyId: uuidSchema.nullable().optional(),
  stateOfOrigin: clearableText(100),
  lga: clearableText(100),
  homeLanguages: clearableText(200),
  nin: ninSchema,
  previousSchool: clearableText(200),
  previousClass: clearableText(100),
  reasonForLeaving: clearableText(500),
  portalManagedByParent: z.boolean().optional(),
  consentPhoto: z.boolean().optional(),
  consentExcursion: z.boolean().optional(),
  consentEmergencyTreatment: z.boolean().optional(),
})

/** Consent fields; recording any of them stamps `consentsRecordedAt`. */
export const STUDENT_CONSENT_FIELDS = [
  'consentPhoto',
  'consentExcursion',
  'consentEmergencyTreatment',
] as const

export const studentCreateSchema = studentBaseSchema.refine(
  (d) =>
    d.currentSectionId === undefined || d.currentClassId !== undefined,
  {
    message: 'currentClassId is required when currentSectionId is provided.',
    path: ['currentClassId'],
  },
)
export type StudentCreate = z.infer<typeof studentCreateSchema>

export const studentUpdateSchema = studentBaseSchema
  .partial()
  .refine(
    (d) =>
      d.currentSectionId === undefined || d.currentClassId !== undefined,
    {
      message: 'currentClassId is required when currentSectionId is provided.',
      path: ['currentClassId'],
    },
  )
  .refine((d) => Object.keys(d).length > 0, {
    message: 'No changes provided.',
  })
export type StudentUpdate = z.infer<typeof studentUpdateSchema>

export const studentListQuerySchema = paginationQuerySchema.extend({
  status: z.enum(STUDENT_STATUSES).optional(),
  currentClassId: uuidSchema.optional(),
  search: z.string().trim().max(255).optional(),
})
export type StudentListQuery = z.infer<typeof studentListQuerySchema>

// ---------------------------------------------------------------------------
// Parents / guardians
// ---------------------------------------------------------------------------
const parentBaseSchema = z.object({
  firstName: z.string().trim().min(1).max(150),
  lastName: z.string().trim().min(1).max(150),
  otherNames: z.string().trim().max(150).optional(),
  email: z.string().trim().email().max(255).optional().or(z.literal('')),
  phone: z.string().trim().max(50).optional(),
  gender: z.enum(GENDERS).optional(),
  occupation: z.string().trim().max(150).optional(),
  address: z.string().trim().max(2000).optional(),
  photoUrl: z.string().trim().max(1000).optional(),
  isActive: z.boolean().optional(),
  // Optional link to an existing login account (parent portal).
  userId: uuidSchema.nullable().optional(),
  // Registration form fields (Phase 2).
  familyId: uuidSchema.nullable().optional(),
  title: clearableText(30),
  whatsappPhone: clearableText(50),
  employer: clearableText(150),
  employerAddress: clearableText(500),
  staffProfileId: uuidSchema.nullable().optional(),
})

export const parentCreateSchema = parentBaseSchema
export type ParentCreate = z.infer<typeof parentCreateSchema>

export const parentUpdateSchema = parentBaseSchema
  .partial()
  .refine((d) => Object.keys(d).length > 0, {
    message: 'No changes provided.',
  })
export type ParentUpdate = z.infer<typeof parentUpdateSchema>

export const parentListQuerySchema = paginationQuerySchema.extend({
  search: z.string().trim().max(255).optional(),
  isActive: booleanParamSchema,
})
export type ParentListQuery = z.infer<typeof parentListQuerySchema>

// ---------------------------------------------------------------------------
// Teachers
// ---------------------------------------------------------------------------
const teacherBaseSchema = z.object({
  staffNumber: z.string().trim().min(1).max(50),
  firstName: z.string().trim().min(1).max(150),
  lastName: z.string().trim().min(1).max(150),
  otherNames: z.string().trim().max(150).optional(),
  email: z.string().trim().email().max(255).optional().or(z.literal('')),
  phone: z.string().trim().max(50).optional(),
  gender: z.enum(GENDERS).optional(),
  qualification: z.string().trim().max(255).optional(),
  specialization: z.string().trim().max(255).optional(),
  address: z.string().trim().max(2000).optional(),
  photoUrl: z.string().trim().max(1000).optional(),
  hiredAt: dateStringSchema.optional(),
  isActive: z.boolean().optional(),
  // Optional link to an existing login account (teacher portal).
  userId: uuidSchema.nullable().optional(),
})

export const teacherCreateSchema = teacherBaseSchema
export type TeacherCreate = z.infer<typeof teacherCreateSchema>

export const teacherUpdateSchema = teacherBaseSchema
  .partial()
  .refine((d) => Object.keys(d).length > 0, {
    message: 'No changes provided.',
  })
export type TeacherUpdate = z.infer<typeof teacherUpdateSchema>

export const teacherListQuerySchema = paginationQuerySchema.extend({
  search: z.string().trim().max(255).optional(),
  isActive: booleanParamSchema,
})
export type TeacherListQuery = z.infer<typeof teacherListQuerySchema>

// ---------------------------------------------------------------------------
// Staff profiles (non-teaching)
// ---------------------------------------------------------------------------
const staffBaseSchema = z.object({
  staffNumber: z.string().trim().min(1).max(50),
  firstName: z.string().trim().min(1).max(150),
  lastName: z.string().trim().min(1).max(150),
  otherNames: z.string().trim().max(150).optional(),
  jobTitle: z.string().trim().max(150).optional(),
  department: z.string().trim().max(150).optional(),
  email: z.string().trim().email().max(255).optional().or(z.literal('')),
  phone: z.string().trim().max(50).optional(),
  gender: z.enum(GENDERS).optional(),
  hiredAt: dateStringSchema.optional(),
  isActive: z.boolean().optional(),
  // Registration form fields (Phase 2). The category is fixed by how the
  // record was made: teachers get a teaching register row automatically.
  title: clearableText(30),
  address: clearableText(2000),
  whatsappPhone: clearableText(50),
  employmentType: z.enum(EMPLOYMENT_TYPES).nullable().optional(),
  qualification: clearableText(255),
  trcnNumber: clearableText(50),
  previousEmployer: clearableText(200),
  yearsExperience: z.number().int().min(0).max(60).nullable().optional(),
})

export const staffCreateSchema = staffBaseSchema
export type StaffCreate = z.infer<typeof staffCreateSchema>

export const staffUpdateSchema = staffBaseSchema
  .partial()
  .refine((d) => Object.keys(d).length > 0, {
    message: 'No changes provided.',
  })
export type StaffUpdate = z.infer<typeof staffUpdateSchema>

export const staffListQuerySchema = paginationQuerySchema.extend({
  search: z.string().trim().max(255).optional(),
  isActive: booleanParamSchema,
  staffCategory: z.enum(STAFF_CATEGORIES).optional(),
})

// ---------------------------------------------------------------------------
// Staff HR record (staff.hr_records.*)
// ---------------------------------------------------------------------------
export const staffHrRecordSchema = z
  .object({
    dateOfBirth: dateStringSchema.nullable().optional(),
    maritalStatus: clearableText(30),
    stateOfOrigin: clearableText(100),
    lga: clearableText(100),
    nin: ninSchema,
    bankName: clearableText(100),
    bankAccountName: clearableText(150),
    bankAccountNumber: z.preprocess(
      (v) => (typeof v === 'string' && v.trim() === '' ? null : v),
      z
        .string()
        .trim()
        .regex(/^\d{10}$/, 'Account number must be 10 digits (NUBAN)')
        .nullable()
        .optional(),
    ),
    tin: clearableText(30),
    pensionPfa: clearableText(150),
    pensionRsaPin: clearableText(30),
    nextOfKinName: clearableText(150),
    nextOfKinRelationship: clearableText(50),
    nextOfKinPhone: clearableText(50),
    nextOfKinAddress: clearableText(500),
    guarantorName: clearableText(150),
    guarantorPhone: clearableText(50),
    guarantorAddress: clearableText(500),
    bloodGroup: clearableText(10),
    genotype: clearableText(10),
    medicalNotes: clearableText(2000),
  })
  .refine((d) => Object.keys(d).length > 0, {
    message: 'No changes provided.',
  })
export type StaffHrRecordUpdate = z.infer<typeof staffHrRecordSchema>

// ---------------------------------------------------------------------------
// Student health profile (students.health.*)
// ---------------------------------------------------------------------------
export const studentHealthSchema = z
  .object({
    genotype: clearableText(10),
    allergies: clearableText(1000),
    medicalConditions: clearableText(1000),
    medication: clearableText(1000),
    specialNeeds: clearableText(1000),
    immunisationsUpToDate: z.boolean().nullable().optional(),
    doctorName: clearableText(150),
    doctorPhone: clearableText(50),
    notes: clearableText(2000),
  })
  .refine((d) => Object.keys(d).length > 0, {
    message: 'No changes provided.',
  })
export type StudentHealthUpdate = z.infer<typeof studentHealthSchema>

// ---------------------------------------------------------------------------
// Emergency contacts (people who are not registered guardians)
// ---------------------------------------------------------------------------
const emergencyContactBaseSchema = z.object({
  name: z.string().trim().min(1).max(150),
  relationship: z.string().trim().min(1).max(50),
  phone: z
    .string()
    .trim()
    .regex(/^[+0-9()\-\s]{7,50}$/, 'Invalid phone number'),
  canCollect: z.boolean().optional(),
  sortOrder: z.number().int().min(0).max(99).optional(),
})
export const emergencyContactCreateSchema = emergencyContactBaseSchema
export type EmergencyContactCreate = z.infer<typeof emergencyContactCreateSchema>
export const emergencyContactUpdateSchema = emergencyContactBaseSchema
  .partial()
  .refine((d) => Object.keys(d).length > 0, {
    message: 'No changes provided.',
  })
export type EmergencyContactUpdate = z.infer<typeof emergencyContactUpdateSchema>

// ---------------------------------------------------------------------------
// Families (households)
// ---------------------------------------------------------------------------
export const FAMILY_CHANNELS = ['whatsapp', 'sms', 'call', 'email'] as const

const familyBaseSchema = z.object({
  name: z.string().trim().min(1).max(150),
  address: clearableText(2000),
  billingParentId: uuidSchema.nullable().optional(),
  preferredChannel: z.enum(FAMILY_CHANNELS).nullable().optional(),
  preferredLanguage: clearableText(50),
  custodyOrder: z.boolean().optional(),
  custodyNotes: clearableText(2000),
  messagingConsent: z.boolean().optional(),
  // true stamps the acceptance time; false clears it.
  feePolicyAccepted: z.boolean().optional(),
  notes: clearableText(2000),
})
export const familyCreateSchema = familyBaseSchema
export type FamilyCreate = z.infer<typeof familyCreateSchema>
export const familyUpdateSchema = familyBaseSchema
  .partial()
  .refine((d) => Object.keys(d).length > 0, {
    message: 'No changes provided.',
  })
export type FamilyUpdate = z.infer<typeof familyUpdateSchema>

export const familyListQuerySchema = paginationQuerySchema.extend({
  search: z.string().trim().max(255).optional(),
  // 'families' (default): households with two or more registered pupils.
  // 'all': one-child households too.
  households: z.enum(['families', 'all']).optional(),
})
export type FamilyListQuery = z.infer<typeof familyListQuerySchema>

export const FAMILY_MEMBER_KINDS = ['student', 'parent'] as const
export const familyMemberBodySchema = z.object({
  kind: z.enum(FAMILY_MEMBER_KINDS),
  id: uuidSchema,
  // Adding a pupil also brings in their linked guardians who have no
  // family yet (default true).
  includeGuardians: z.boolean().optional(),
})
export type FamilyMemberBody = z.infer<typeof familyMemberBodySchema>
export const familyMemberRemoveQuerySchema = z.object({
  kind: z.enum(FAMILY_MEMBER_KINDS),
  memberId: uuidSchema,
})
export type StaffListQuery = z.infer<typeof staffListQuerySchema>

// ---------------------------------------------------------------------------
// Student <-> Parent link
// ---------------------------------------------------------------------------
export const studentParentBodySchema = z.object({
  parentId: uuidSchema,
  relationship: z.string().trim().min(1).max(50),
  isPrimary: z.boolean().optional(),
  isEmergencyContact: z.boolean().optional(),
})
export type StudentParentBody = z.infer<typeof studentParentBodySchema>

export const studentParentUpdateSchema = z
  .object({
    relationship: z.string().trim().min(1).max(50).optional(),
    isPrimary: z.boolean().optional(),
    isEmergencyContact: z.boolean().optional(),
  })
  .refine((d) => Object.keys(d).length > 0, {
    message: 'No changes provided.',
  })
export type StudentParentUpdate = z.infer<typeof studentParentUpdateSchema>

// ---------------------------------------------------------------------------
// Student enrollments
// ---------------------------------------------------------------------------
const enrollmentBaseSchema = z.object({
  studentId: uuidSchema,
  sessionId: uuidSchema,
  termId: uuidSchema.optional(),
  classId: uuidSchema,
  sectionId: uuidSchema.optional(),
  rollNumber: z.string().trim().max(50).optional(),
  enrollmentDate: dateStringSchema,
  status: z.enum(ENROLLMENT_STATUSES).optional(),
  notes: z.string().trim().max(500).optional(),
})

export const enrollmentCreateSchema = enrollmentBaseSchema.refine(
  (d) => d.sectionId === undefined || d.classId !== undefined,
  {
    message: 'classId is required when sectionId is provided.',
    path: ['classId'],
  },
)
export type EnrollmentCreate = z.infer<typeof enrollmentCreateSchema>

export const enrollmentUpdateSchema = z
  .object({
    classId: uuidSchema.optional(),
    sectionId: uuidSchema.optional(),
    rollNumber: z.string().trim().max(50).optional(),
    enrollmentDate: dateStringSchema.optional(),
    status: z.enum(ENROLLMENT_STATUSES).optional(),
    notes: z.string().trim().max(500).optional(),
  })
  .refine(
    (d) => d.sectionId === undefined || d.classId !== undefined,
    {
      message: 'classId is required when sectionId is provided.',
      path: ['classId'],
    },
  )
  .refine((d) => Object.keys(d).length > 0, {
    message: 'No changes provided.',
  })
export type EnrollmentUpdate = z.infer<typeof enrollmentUpdateSchema>

export const enrollmentListQuerySchema = paginationQuerySchema.extend({
  studentId: uuidSchema.optional(),
  sessionId: uuidSchema.optional(),
  classId: uuidSchema.optional(),
  sectionId: uuidSchema.optional(),
  status: z.enum(ENROLLMENT_STATUSES).optional(),
})
export type EnrollmentListQuery = z.infer<typeof enrollmentListQuerySchema>
