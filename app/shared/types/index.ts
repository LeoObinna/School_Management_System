/**
 * Shared TypeScript types used by both client (app/) and server (server/).
 *
 * These types describe the core domain entities. More types are added
 * per module in Phase 1+.
 */

export interface HealthResponse {
  status: 'ok' | 'degraded' | 'down'
  service: string
  version: string
  timestamp: string
  database: boolean
}

export interface ApiErrorShape {
  message: string
  status: number | null
  errors?: Record<string, string[]>
}

// ---------------------------------------------------------------------------
// Auth & Users
// ---------------------------------------------------------------------------

export interface User {
  id: string
  name: string
  email: string
  phone?: string | null
  avatarUrl?: string | null
  isActive: boolean
  emailVerifiedAt?: string | null
  lastLoginAt?: string | null
  createdAt: string
  updatedAt: string
}

export interface Role {
  id: string
  name: string
  slug: string
  description?: string | null
  createdAt: string
  updatedAt: string
}

// Authenticated user as returned by the API — never includes password.
export interface AuthUser {
  id: string
  name: string
  email: string
  phone?: string | null
  avatarUrl?: string | null
  isActive: boolean
  /** True until the user replaces an invitation/initial password. */
  mustChangePassword: boolean
  mfaEnabled: boolean
  /** Privileged roles must enroll a second factor before using the portal. */
  mfaRequired: boolean
}

// ---------------------------------------------------------------------------
// Phase 6 — admin user & role management
// ---------------------------------------------------------------------------

/** One row in the admin user list (GET /users). Never includes a password. */
export interface UserListItem {
  id: string
  name: string
  email: string
  phone: string | null
  avatarUrl: string | null
  isActive: boolean
  emailVerifiedAt: string | null
  lastLoginAt: string | null
  failedLoginAttempts: number
  lockedUntil: string | null
  lastFailedLoginAt: string | null
  createdAt: string
  updatedAt: string
  roles: string[]
}

/** Single user with effective permission slugs (GET /users/{id}). */
export interface UserDetail extends UserListItem {
  permissions: string[]
}

/** One row in the admin roles list (GET /roles). */
export interface RoleListItem {
  id: string
  name: string
  slug: string
  description: string | null
  isSystem: boolean
  permissionCount: number
  createdAt: string
  updatedAt: string
}

/** Single role with its permission slugs grouped (GET /roles/{id}). */
export interface RoleDetail extends RoleListItem {
  permissions: {
    slug: string
    name: string
    group: string | null
  }[]
}

// GET /api/v1/auth/me
export interface AuthSessionResponse {
  user: AuthUser
  roles: RoleSlug[]
  permissions: string[]
  csrfToken: string
}

// POST /api/v1/auth/login
/**
 * Login either completes (session issued) or asks for the second factor.
 * The challenge token is short-lived and only valid for /auth/mfa/verify.
 */
export type LoginResponse = AuthSessionResponse | MfaChallengeResponse

export interface MfaChallengeResponse {
  mfaRequired: true
  challengeToken: string
  expiresInSeconds: number
}

/** POST /api/v1/auth/mfa/enroll — setup payload for the authenticator app. */
export interface MfaEnrollmentStart {
  secret: string
  otpauthUri: string
  /** Server-rendered SVG so the browser needs no QR library. */
  qrSvg: string
}

/** POST /api/v1/auth/mfa/confirm — shown exactly once after enrollment. */
export interface MfaEnrollmentConfirm {
  recoveryCodes: string[]
}

/** POST /api/v1/auth/invitations/accept */
export interface InvitationAcceptResponse extends MessageResponse {
  email: string
}

export interface MessageResponse {
  message: string
}

export interface Permission {
  id: string
  name: string
  slug: string
  group?: string | null
  description?: string | null
}

// Initial roles per README §7
export type RoleSlug =
  | 'super_admin'
  | 'admin'
  | 'owner'
  | 'accountant'
  | 'security'
  | 'head_of_security'
  | 'teacher'
  | 'head_of_department'
  | 'exam_officer'
  | 'nurse'
  | 'librarian'
  | 'transport_officer'
  | 'receptionist'
  | 'hr_officer'
  | 'counsellor'
  | 'it_officer'
  | 'student'
  | 'parent'

// ---------------------------------------------------------------------------
// Pagination
// ---------------------------------------------------------------------------

export interface Paginated<T> {
  data: T[]
  meta: {
    currentPage: number
    perPage: number
    total: number
    lastPage: number
  }
}

// ---------------------------------------------------------------------------
// Academic foundation (README §13, Phase 3)
// ---------------------------------------------------------------------------

export interface AcademicSession {
  id: string
  name: string
  slug: string
  startDate: string | null
  endDate: string | null
  isCurrent: boolean
  isActive: boolean
  createdAt: string
  updatedAt: string
}

export interface Term {
  id: string
  sessionId: string
  name: string
  slug: string
  sequence: number
  startDate: string | null
  endDate: string | null
  isCurrent: boolean
  isActive: boolean
  createdAt: string
  updatedAt: string
}

// ---------------------------------------------------------------------------
// School setup (Phase 1 Step 8): calendar days and report-card templates
// ---------------------------------------------------------------------------

export type CalendarDayKind =
  | 'school_day'
  | 'holiday'
  | 'weekend'
  | 'exam'
  | 'event'
  | 'closure'

export interface SchoolCalendarDay {
  id: string
  campusId: string
  sessionId: string | null
  termId: string | null
  date: string
  kind: CalendarDayKind
  isSchoolDay: boolean
  label: string | null
  createdById: string | null
  createdAt: string
  updatedAt: string
}

export interface ReportCardTemplateConfig {
  sections: { key: string; label: string; enabled: boolean }[]
  showPosition: boolean
  showAttendance: boolean
  showTeacherRemark: boolean
  showPrincipalRemark: boolean
  gradingScaleId?: string
}

export interface ReportCardTemplate {
  id: string
  campusId: string
  name: string
  version: number
  config: ReportCardTemplateConfig
  isActive: boolean
  createdById: string | null
  createdAt: string
  updatedAt: string
}

export interface SchoolClass {
  id: string
  name: string
  slug: string
  level: string | null
  sequence: number
  isActive: boolean
  createdAt: string
  updatedAt: string
}export interface Section {
  id: string
  classId: string
  name: string
  slug: string
  capacity: number | null
  room: string | null
  isActive: boolean
  createdAt: string
  updatedAt: string
}

export interface Subject {
  id: string
  name: string
  slug: string
  code: string | null
  description: string | null
  isActive: boolean
  createdAt: string
  updatedAt: string
}

export interface ClassSubject {
  classId: string
  subjectId: string
  isCompulsory: boolean
  maxScore: number | null
  createdAt: string
}

// Class-subject row joined with the subject catalog.
export interface ClassSubjectDetail extends ClassSubject {
  subject: Subject
}

export interface TeacherSubject {
  teacherId: string
  subjectId: string
  createdAt: string
}

export interface TeacherSubjectDetail extends TeacherSubject {
  subject: Subject
}

export interface TeacherClassAssignment {
  id: string
  teacherId: string
  classId: string
  sectionId: string | null
  subjectId: string
  sessionId: string
  isPrimaryTeacher: boolean
  createdAt: string
}

// Assignment row joined with the related display names.
export interface TeacherClassAssignmentDetail
  extends TeacherClassAssignment {
  teacherName: string
  className: string
  sectionName: string | null
  subjectName: string
  sessionName: string
  /** Explicit term for `isPrimaryTeacher` (requirements §17). */
  assignmentRole: 'class_teacher' | 'subject_teacher'
}

// ---------------------------------------------------------------------------
// Result workflow (README §18)
// ---------------------------------------------------------------------------

export type ResultStatus = 'draft' | 'submitted' | 'approved' | 'published'

// ---------------------------------------------------------------------------
// Attendance statuses (README §15)
// ---------------------------------------------------------------------------

export type AttendanceStatus = 'present' | 'absent' | 'late' | 'excused'

// ---------------------------------------------------------------------------
// Student lifecycle (README §14)
// ---------------------------------------------------------------------------

export type StudentStatus =
  | 'applicant'
  | 'admitted'
  | 'enrolled'
  | 'active'
  | 'graduated'
  | 'transferred'
  | 'withdrawn'
  | 'archived'

// ---------------------------------------------------------------------------
// People (README §14, Phase 4)
// ---------------------------------------------------------------------------

export type StudentEntryType =
  | 'new'
  | 'transfer_in'
  | 'returning'
  | 'sibling'
  | 'scholarship'

export type StudentExitReason =
  | 'withdrawal'
  | 'graduation'
  | 'transfer_out'
  | 'expulsion'
  | 'other'

export interface Student {
  id: string
  userId: string | null
  admissionNumber: string
  firstName: string
  lastName: string
  otherNames: string | null
  gender: string | null
  dateOfBirth: string | null
  bloodGroup: string | null
  nationality: string | null
  religion: string | null
  address: string | null
  photoUrl: string | null
  status: StudentStatus
  currentClassId: string | null
  currentSectionId: string | null
  enrolledAt: string | null
  entryType: StudentEntryType
  exitReason: StudentExitReason | null
  exitDate: string | null
  exitNotes: string | null
  familyId: string | null
  stateOfOrigin: string | null
  lga: string | null
  homeLanguages: string | null
  nin: string | null
  previousSchool: string | null
  previousClass: string | null
  reasonForLeaving: string | null
  portalManagedByParent: boolean
  consentPhoto: boolean
  consentExcursion: boolean
  consentEmergencyTreatment: boolean
  consentsRecordedAt: string | null
  createdAt: string
  updatedAt: string
  deletedAt: string | null
}

export type Gender = 'male' | 'female' | 'other'

export interface Parent {
  id: string
  userId: string | null
  firstName: string
  lastName: string
  otherNames: string | null
  email: string | null
  phone: string | null
  gender: string | null
  occupation: string | null
  address: string | null
  photoUrl: string | null
  familyId: string | null
  title: string | null
  whatsappPhone: string | null
  employer: string | null
  employerAddress: string | null
  staffProfileId: string | null
  isActive: boolean
  createdAt: string
  updatedAt: string
  deletedAt: string | null
}

export interface Teacher {
  id: string
  userId: string | null
  staffNumber: string
  firstName: string
  lastName: string
  otherNames: string | null
  email: string | null
  phone: string | null
  gender: string | null
  qualification: string | null
  specialization: string | null
  address: string | null
  photoUrl: string | null
  hiredAt: string | null
  isActive: boolean
  createdAt: string
  updatedAt: string
  deletedAt: string | null
}

export interface StaffProfile {
  id: string
  userId: string | null
  staffNumber: string
  firstName: string
  lastName: string
  otherNames: string | null
  jobTitle: string | null
  department: string | null
  email: string | null
  phone: string | null
  gender: string | null
  hiredAt: string | null
  staffCategory: StaffCategory
  teacherId: string | null
  title: string | null
  address: string | null
  whatsappPhone: string | null
  employmentType: EmploymentType | null
  qualification: string | null
  trcnNumber: string | null
  previousEmployer: string | null
  yearsExperience: number | null
  isActive: boolean
  createdAt: string
  updatedAt: string
  deletedAt: string | null
}

export type StaffCategory = 'teaching' | 'non_teaching'
export type EmploymentType = 'full_time' | 'part_time' | 'contract'

/** Staff identity, bank, tax, pension, next-of-kin and guarantor details. */
export interface StaffHrRecord {
  staffProfileId: string
  dateOfBirth: string | null
  maritalStatus: string | null
  stateOfOrigin: string | null
  lga: string | null
  nin: string | null
  bankName: string | null
  bankAccountName: string | null
  bankAccountNumber: string | null
  tin: string | null
  pensionPfa: string | null
  pensionRsaPin: string | null
  nextOfKinName: string | null
  nextOfKinRelationship: string | null
  nextOfKinPhone: string | null
  nextOfKinAddress: string | null
  guarantorName: string | null
  guarantorPhone: string | null
  guarantorAddress: string | null
  bloodGroup: string | null
  genotype: string | null
  medicalNotes: string | null
  updatedById: string | null
  createdAt: string | null
  updatedAt: string | null
}

export interface StudentHealthProfile {
  studentId: string
  genotype: string | null
  allergies: string | null
  medicalConditions: string | null
  medication: string | null
  specialNeeds: string | null
  immunisationsUpToDate: boolean | null
  doctorName: string | null
  doctorPhone: string | null
  notes: string | null
  updatedById: string | null
  createdAt: string | null
  updatedAt: string | null
}

export interface StudentEmergencyContact {
  id: string
  studentId: string
  name: string
  relationship: string
  phone: string
  canCollect: boolean
  sortOrder: number
  createdAt: string
  updatedAt: string
}

export type FamilyChannel = 'whatsapp' | 'sms' | 'call' | 'email'

export interface Family {
  id: string
  familyNumber: string
  name: string
  address: string | null
  billingParentId: string | null
  preferredChannel: FamilyChannel | null
  preferredLanguage: string | null
  custodyOrder: boolean
  custodyNotes: string | null
  messagingConsent: boolean
  feePolicyAcceptedAt: string | null
  notes: string | null
  createdAt: string
  updatedAt: string
  deletedAt: string | null
}

export interface FamilyListItem extends Family {
  studentCount: number
  parentCount: number
  /** Two or more registered pupils; a one-child household is not a family. */
  isFamily: boolean
}

export interface FamilyStudentMember {
  id: string
  admissionNumber: string
  firstName: string
  lastName: string
  status: StudentStatus
  currentClassId: string | null
  className: string | null
}

export interface FamilyParentMember {
  id: string
  firstName: string
  lastName: string
  title: string | null
  phone: string | null
  whatsappPhone: string | null
  email: string | null
  hasAccount: boolean
  isStaff: boolean
}

export interface FamilyDetail extends Family {
  students: FamilyStudentMember[]
  parents: FamilyParentMember[]
}

export interface StudentParent {
  studentId: string
  parentId: string
  relationship: string
  isPrimary: boolean
  isEmergencyContact: boolean
  createdAt: string
}

// Student-parent link joined with the parent profile.
export interface StudentParentDetail extends StudentParent {
  parent: Parent
}

// Parent's children listing (parent id + link joined with student).
export interface ParentChildDetail extends StudentParent {
  student: Student
}

/** Shared staff, parent and self-service student profile payload. */
export interface StudentProfileDetail {
  student: Student
  enrollments: StudentEnrollmentDetail[]
  guardians: StudentParentDetail[]
}

// ---------------------------------------------------------------------------
// Student enrollments (README §14)
// ---------------------------------------------------------------------------

export type EnrollmentStatus =
  | 'active'
  | 'completed'
  | 'promoted'
  | 'repeated'
  | 'withdrawn'

export interface StudentEnrollment {
  id: string
  studentId: string
  sessionId: string
  termId: string | null
  classId: string
  sectionId: string | null
  rollNumber: string | null
  enrollmentDate: string
  status: EnrollmentStatus
  notes: string | null
  createdAt: string
  updatedAt: string
}

export interface StudentEnrollmentDetail extends StudentEnrollment {
  studentName: string
  className: string
  sectionName: string | null
  sessionName: string
  termName: string | null
}

/** One active student on the year-end promotion screen. */
export interface PromotionCandidate {
  studentId: string
  admissionNumber: string
  firstName: string
  lastName: string
  status: string
  classId: string
  className: string
  sectionName: string | null
  enrollmentId: string
}

export interface PromotionRunResult {
  promoted: number
  repeated: number
  graduated: number
  transferred: number
  skipped: number
}

// ---------------------------------------------------------------------------
// Staff substitution (Student safety & operations)
// ---------------------------------------------------------------------------

export type SubstitutionStatus =
  | 'planned'
  | 'confirmed'
  | 'completed'
  | 'cancelled'

export interface StaffSubstitutionItem {
  id: string
  personType: 'teacher' | 'staff'
  teacherId: string | null
  staffProfileId: string | null
  substituteTeacherId: string
  date: string
  classId: string | null
  reason: string | null
  status: SubstitutionStatus
  notes: string | null
  createdById: string | null
  createdAt: string
  updatedAt: string
  absentPersonName: string
  substituteName: string
  className: string | null
  createdByName: string | null
}

// ---------------------------------------------------------------------------
// Timetable (README §16)
// ---------------------------------------------------------------------------

export type Weekday =
  | 'monday'
  | 'tuesday'
  | 'wednesday'
  | 'thursday'
  | 'friday'
  | 'saturday'
  | 'sunday'

export interface TimetableEntry {
  id: string
  sessionId: string
  termId: string | null
  classId: string
  sectionId: string | null
  subjectId: string
  teacherId: string
  room: string | null
  weekday: Weekday
  startTime: string
  endTime: string
  createdAt: string
  updatedAt: string
}

export interface TimetableEntryDetail extends TimetableEntry {
  className: string
  sectionName: string | null
  subjectName: string
  teacherName: string
  sessionName: string
  termName: string | null
}

// ---------------------------------------------------------------------------
// Attendance (README §15)
// ---------------------------------------------------------------------------

export type AttendanceSessionStatus = 'open' | 'submitted' | 'approved'
export type AttendanceSource = 'teacher' | 'gate_premark' | 'correction'

export interface AttendanceSession {
  id: string
  sessionId: string
  termId: string | null
  classId: string
  sectionId: string | null
  date: string
  status: AttendanceSessionStatus
  markedById: string | null
  approvedById: string | null
  approvedAt: string | null
  notes: string | null
  createdAt: string
  updatedAt: string
}

export interface AttendanceRecord {
  id: string
  attendanceSessionId: string
  studentId: string
  status: AttendanceStatus
  remark: string | null
  source: AttendanceSource
  preMarkedAt: string | null
  revisedAt: string | null
  revisedById: string | null
  createdAt: string
  updatedAt: string
}

export interface AttendanceRecordDetail extends AttendanceRecord {
  studentName: string
  admissionNumber: string
}

export interface AttendanceSessionDetail extends AttendanceSession {
  className: string
  sectionName: string | null
  sessionName: string
  termName: string | null
  records: AttendanceRecordDetail[]
}

// List rows summarize the register header plus record count and names.
export interface AttendanceSessionListItem extends AttendanceSession {
  className: string
  sectionName: string | null
  termName: string | null
  recordCount: number
}

// One row of a class attendance percentage report.
export interface AttendanceReportRow {
  studentId: string
  admissionNumber: string
  studentName: string
  total: number
  present: number
  absent: number
  late: number
  excused: number
  // (present + late) / total, rounded to 1 dp; null when no records.
  attendanceRate: number | null
}

// A single day in a student's attendance history.
export interface StudentAttendanceDay {
  attendanceSessionId: string
  date: string
  status: AttendanceStatus
  remark: string | null
  className: string
  sectionName: string | null
  sessionStatus: AttendanceSessionStatus
}

export interface StudentAttendanceSummary {
  total: number
  present: number
  absent: number
  late: number
  excused: number
  attendanceRate: number | null
}

// ---------------------------------------------------------------------------
// Assignments, attachments and submissions (README §17)
// ---------------------------------------------------------------------------

export type PublicationStatus = 'draft' | 'scheduled' | 'published' | 'archived'
export type SubmissionStatus =
  | 'draft'
  | 'submitted'
  | 'late'
  | 'graded'
  | 'returned'

export interface Assignment {
  id: string
  teacherId: string
  classId: string
  sectionId: string | null
  subjectId: string
  sessionId: string
  termId: string | null
  title: string
  instructions: string | null
  maxScore: number
  dueDate: string | null
  publishedAt: string | null
  status: PublicationStatus
  createdAt: string
  updatedAt: string
}

export interface AssignmentAttachment {
  id: string
  assignmentId: string
  objectKey: string
  fileName: string
  mimeType: string | null
  sizeBytes: number
  uploadedById: string | null
  createdAt: string
}

// Lesson notes (Phase 16D): teacher-authored notes with optional R2
// attachments served through the authorized download route only.
export interface LessonNoteFile {
  id: string
  noteId: string
  objectKey: string
  fileName: string
  mimeType: string | null
  sizeBytes: number | null
  uploadedById: string | null
  createdAt: string
}

export interface LessonNote {
  id: string
  teacherId: string
  classId: string
  subjectId: string
  sessionId: string
  termId: string | null
  week: number | null
  title: string
  content: string
  createdAt: string
  updatedAt: string
}

export interface LessonNoteDetail extends LessonNote {
  teacherName: string
  className: string
  subjectName: string
  sessionName: string
  termName: string | null
  files: LessonNoteFile[]
}

// ---------------------------------------------------------------------------
// Phase 17: notification preferences + newsletter
// ---------------------------------------------------------------------------

/** GET/PATCH /api/v1/me/notification-preferences */
export interface NotificationPreferences {
  announcementEmail: boolean
  feeReminderEmail: boolean
  resultPublishedEmail: boolean
  paymentReceiptEmail: boolean
  urgentSms: boolean
  updatedAt: string | null
}

/** POST /api/v1/newsletter/subscribe response */
export interface NewsletterSubscriptionResult {
  email: string
  status: 'subscribed' | 'unsubscribed'
  subscribedAt: string | null
}

/** GET /api/v1/admin/newsletter-subscriptions row */
export interface NewsletterSubscriptionRow {
  id: string
  email: string
  name: string | null
  status: 'subscribed' | 'unsubscribed'
  subscribedAt: string | null
  unsubscribedAt: string | null
  createdAt: string
}

export interface AssignmentSubmission {
  id: string
  assignmentId: string
  studentId: string
  textContent: string | null
  objectKey: string | null
  fileName: string | null
  mimeType: string | null
  sizeBytes: number | null
  submittedAt: string | null
  status: SubmissionStatus
  score: number | null
  feedback: string | null
  gradedById: string | null
  gradedAt: string | null
  createdAt: string
  updatedAt: string
}

export interface AssignmentDetail extends Assignment {
  className: string
  sectionName: string | null
  subjectName: string
  teacherName: string
  sessionName: string
  termName: string | null
  attachments: AssignmentAttachment[]
}

export interface AssignmentListItem extends Assignment {
  className: string
  sectionName: string | null
  subjectName: string
  teacherName: string
  // Populated on student-facing lists.
  mySubmission: AssignmentSubmission | null
}

export interface SubmissionDetail extends AssignmentSubmission {
  studentName: string
  admissionNumber: string
  assignmentTitle: string
  maxScore: number
}

// ---------------------------------------------------------------------------
// Learning resources
// ---------------------------------------------------------------------------

export interface LearningResource {
  id: string
  title: string
  description: string | null
  classId: string | null
  subjectId: string | null
  uploadedById: string | null
  objectKey: string
  fileName: string
  mimeType: string | null
  isPublished: boolean
  createdAt: string
}

export interface LearningResourceListItem extends LearningResource {
  className: string | null
  subjectName: string | null
  uploadedByName: string | null
}

// ---------------------------------------------------------------------------
// Staff document library (README §23, Phase 14B)
// ---------------------------------------------------------------------------

export type DocumentVisibility = 'staff' | 'admin'
export type DocumentOwnerType = 'school' | 'staff' | 'student'
export type DocumentConfidentiality =
  | 'public'
  | 'internal'
  | 'restricted'
  | 'confidential'
export type DocumentStatus =
  | 'draft'
  | 'submitted'
  | 'under_review'
  | 'approved'
  | 'rejected'
  | 'published'
  | 'archived'
  | 'expired'

// Phase 7 — scan gate, encryption, access audit, consent, retention.
export type DocumentScanStatus = 'pending' | 'clean' | 'infected' | 'failed'
export type DocumentEncryption = 'none' | 'aes_gcm'
export type DocumentRetentionClass =
  | 'standard'
  | 'academic'
  | 'financial'
  | 'medical'
  | 'permanent'
export type DocumentAccessAction =
  | 'view'
  | 'download'
  | 'upload'
  | 'version'
  | 'submit'
  | 'approve'
  | 'reject'
  | 'archive'
  | 'consent'
  | 'retention'
  | 'purge'
export type DocumentAccessOutcome = 'allowed' | 'denied'
export type DocumentConsentStatus = 'granted' | 'revoked'

export interface Document {
  id: string
  ownerType: DocumentOwnerType
  ownerId: string | null
  objectKey: string
  fileName: string
  mimeType: string | null
  sizeBytes: number | null
  title: string
  description: string | null
  category: string | null
  visibility: DocumentVisibility
  confidentialityLevel: DocumentConfidentiality
  status: DocumentStatus
  version: number
  replacesDocumentId: string | null
  approvedById: string | null
  approvedAt: string | null
  rejectionReason: string | null
  expiresAt: string | null
  expiryNotifiedAt: string | null
  submittedAt: string | null
  // Phase 7
  contentHash: string | null
  scanStatus: DocumentScanStatus
  scanEngine: string | null
  scanDetail: string | null
  scannedAt: string | null
  encryption: DocumentEncryption
  retentionClass: DocumentRetentionClass
  retainUntil: string | null
  legalHold: boolean
  legalHoldReason: string | null
  approvalRequestId: string | null
  purgedAt: string | null
  createdById: string | null
  createdAt: string
  updatedAt: string
}

export interface DocumentListItem extends Document {
  createdByName: string | null
  approvedByName?: string | null
}

export interface DocumentAccess {
  document: Document
  objectKey: string
}

export interface DocumentVersion {
  id: string
  documentId: string
  version: number
  objectKey: string
  fileName: string
  mimeType: string | null
  sizeBytes: number | null
  contentHash: string | null
  scanStatus: DocumentScanStatus
  encryption: DocumentEncryption
  uploadedById: string | null
  uploadedByName?: string | null
  createdAt: string
}

export interface DocumentAccessLogEntry {
  id: string
  documentId: string | null
  documentTitle: string | null
  userId: string | null
  userName?: string | null
  action: DocumentAccessAction
  outcome: DocumentAccessOutcome
  ipHash: string | null
  userAgent: string | null
  detail: string | null
  createdAt: string
}

export interface DocumentConsent {
  id: string
  documentId: string
  ownerType: DocumentOwnerType
  ownerId: string
  guardianUserId: string | null
  consentType: string
  status: DocumentConsentStatus
  grantedAt: string | null
  revokedAt: string | null
  expiresAt: string | null
  createdById: string | null
  createdAt: string
  updatedAt: string
}

export interface DocumentPurgeCandidate {
  id: string
  title: string
  objectKey: string
  retentionClass: DocumentRetentionClass
  retainUntil: string | null
  legalHold: boolean
  purgedAt: string | null
}

export interface DocumentPurgeOutcome {
  purged: number
  skipped: number
  keysDeleted: number
}

export interface DocumentSignedUrl {
  token: string
  url: string
  expiresAt: string
}

// ---------------------------------------------------------------------------
// Inventory ledger (README §41, Phase 14C)
// ---------------------------------------------------------------------------

export type InventoryItemType = 'book' | 'equipment'
export type InventoryCondition =
  | 'new'
  | 'good'
  | 'fair'
  | 'poor'
  | 'damaged'
export type InventoryStatus = 'active' | 'retired'

export interface InventoryItem {
  id: string
  name: string
  itemType: InventoryItemType
  category: string | null
  identifier: string | null
  quantity: number
  availableQuantity: number
  location: string | null
  condition: InventoryCondition
  status: InventoryStatus
  notes: string | null
  createdById: string | null
  createdAt: string
  updatedAt: string
}

export interface InventoryItemListItem extends InventoryItem {
  createdByName: string | null
}

// ---------------------------------------------------------------------------
// Exams, assessments, grading, results & report cards (README §18, Phase 7)
// ---------------------------------------------------------------------------

export type ExamStatus = 'open' | 'closed'

/** Head-of-department moderation state for an exam paper. */
export type ExamModerationStatus =
  | 'draft'
  | 'submitted'
  | 'approved'
  | 'rejected'

export interface AssessmentType {
  id: string
  name: string
  slug: string
  weight: string
  description: string | null
  isActive: boolean
  createdAt: string
}

export interface GradingScaleItem {
  id: string
  scaleId: string
  grade: string
  minScore: string
  maxScore: string
  remark: string | null
  points: string | null
  createdAt: string
}

export interface GradingScale {
  id: string
  sessionId: string | null
  name: string
  isActive: boolean
  createdAt: string
  updatedAt: string
}

export interface GradingScaleDetail extends GradingScale {
  items: GradingScaleItem[]
}

export interface Exam {
  id: string
  sessionId: string
  termId: string | null
  classId: string
  name: string
  startDate: string | null
  endDate: string | null
  status: ExamStatus
  moderationStatus: ExamModerationStatus
  moderatedById: string | null
  moderatedAt: string | null
  moderationNotes: string | null
  paperLockedAt: string | null
  paperLockedById: string | null
  approvalRequestId: string | null
  paperReleasedAt: string | null
  createdAt: string
  updatedAt: string
}

export interface ExamSubject {
  id: string
  examId: string
  subjectId: string
  maxScore: string
  examDate: string | null
  createdAt: string
}

export interface ExamSubjectDetail extends ExamSubject {
  subjectName: string
  subjectCode: string | null
}

export interface ExamDetail extends Exam {
  className: string
  sessionName: string
  termName: string | null
  subjects: ExamSubjectDetail[]
}

export interface ExamListItem extends Exam {
  className: string
  sessionName: string
  termName: string | null
  subjectCount: number
}

export interface AssessmentScore {
  id: string
  studentId: string
  subjectId: string
  sessionId: string
  termId: string | null
  assessmentTypeId: string
  score: string
  maxScore: string
  enteredById: string | null
  createdAt: string
  updatedAt: string
}

export interface AssessmentScoreDetail extends AssessmentScore {
  studentName: string
  admissionNumber: string
  subjectName: string
  assessmentTypeName: string
}

export interface ExamScore {
  id: string
  examSubjectId: string
  studentId: string
  score: string
  grade: string | null
  enteredById: string | null
  createdAt: string
  updatedAt: string
}

export interface ExamScoreDetail extends ExamScore {
  studentName: string
  admissionNumber: string
  subjectName: string
  subjectCode: string | null
  maxScore: string
  examDate: string | null
}

export interface ResultPublication {
  id: string
  sessionId: string
  termId: string
  classId: string
  sectionId: string | null
  status: ResultStatus
  submittedById: string | null
  submittedAt: string | null
  approvedById: string | null
  approvedAt: string | null
  publishedById: string | null
  publishedAt: string | null
  approvalRequestId: string | null
  createdAt: string
  updatedAt: string
}

export interface ResultPublicationDetail extends ResultPublication {
  className: string
  sectionName: string | null
  sessionName: string
  termName: string | null
}

export interface ReportCard {
  id: string
  studentId: string
  sessionId: string
  termId: string
  classId: string
  sectionId: string | null
  version: number
  supersedesId: string | null
  archivedAt: string | null
  totalScore: string | null
  averageScore: string | null
  overallGrade: string | null
  position: number | null
  positionOutOf: number | null
  attendanceSummary: string | null
  teacherRemark: string | null
  principalRemark: string | null
  objectKey: string | null
  status: ResultStatus
  generatedById: string | null
  publishedAt: string | null
  approvalRequestId: string | null
  createdAt: string
  updatedAt: string
}

export interface ReportCardDetail extends ReportCard {
  studentName: string
  admissionNumber: string
  className: string
  sectionName: string | null
  sessionName: string
  termName: string | null
  subjectResults: SubjectResult[]
  /**
   * True when the school's "hold report cards for unpaid fees" policy is
   * on and the student has an outstanding balance for this session. The
   * card is still listed (so the family sees it exists) but grades and
   * the PDF are withheld until the balance is cleared.
   */
  heldForUnpaid: boolean
}

// One subject's aggregated result for a student.
export interface SubjectResult {
  subjectId: string
  subjectName: string
  subjectCode: string | null
  assessmentScores: {
    assessmentTypeId: string
    assessmentTypeName: string
    score: string
    maxScore: string
  }[]
  examScores: {
    examId: string
    examName: string
    score: string
    maxScore: string
    grade: string | null
  }[]
  totalScore: string
  maxScore: string
  percentage: string
  grade: string | null
}

// Student-wide summary returned by GET /students/{id}/results.
export interface StudentResultSummary {
  studentId: string
  studentName: string
  admissionNumber: string
  sessionId: string
  sessionName: string
  termId: string | null
  termName: string | null
  classId: string | null
  className: string | null
  publicationStatus: ResultStatus | null
  subjects: SubjectResult[]
  totalScore: string | null
  averageScore: string | null
  overallGrade: string | null
  position: number | null
  positionOutOf: number | null
}

// GET /api/v1/my/school-context — resolves the current user's student id
// (for student logins) or list of children (for parent logins). Staff get
// null fields; the /results page is not for them.
export interface MySchoolContext {
  studentId: string | null
  children: {
    id: string
    admissionNumber: string | null
    name: string
  }[]
}

// ---------------------------------------------------------------------------
// Phase 8 — Finance (README §19)
// ---------------------------------------------------------------------------
export type InvoiceStatus =
  | 'draft'
  | 'issued'
  | 'partially_paid'
  | 'paid'
  | 'overdue'
  | 'void'

export type PaymentStatus = 'pending' | 'verified' | 'failed' | 'refunded'

export type PaymentMethod =
  | 'cash'
  | 'bank_transfer'
  | 'card'
  | 'online_gateway'
  | 'cheque'
  | 'other'

export interface FeeItem {
  id: string
  feeStructureId: string
  name: string
  description: string | null
  amount: number
  isOptional: boolean
  dueDate: string | null
  /** The bill row this item is charged under (Phase 3b). */
  feeHeadId: string | null
  createdAt: string
}

export type FeeHeadSection = 'termly' | 'annual' | 'one_off' | 'other'
export type FeeHeadPricing = 'structure' | 'option'

export interface FeeHeadOption {
  id: string
  feeHeadId: string
  label: string
  amount: number
  sortOrder: number
  isActive: boolean
  createdAt: string
  updatedAt: string
}

/** A row of the school's unified bill. */
export interface FeeHead {
  id: string
  name: string
  section: FeeHeadSection
  sortOrder: number
  discountable: boolean
  pricing: FeeHeadPricing
  defaultQuantity: number
  isActive: boolean
  createdAt: string
  updatedAt: string
  options: FeeHeadOption[]
}

/** A pupil's chosen size or service. */
export interface StudentFeeSelection {
  id: string
  studentId: string
  feeHeadId: string
  feeHeadName: string
  section: FeeHeadSection
  optionId: string
  optionLabel: string
  optionAmount: number
  optionActive: boolean
  quantity: number
  notes: string | null
  updatedAt: string
}

export type FeeStructureApprovalStatus =
  | 'draft'
  | 'pending'
  | 'approved'
  | 'rejected'

export interface FeeStructure {
  id: string
  sessionId: string
  classId: string | null
  /** Null: charged every term. */
  termId: string | null
  name: string
  description: string | null
  isActive: boolean
  /** Owner sign-off state (requirements §6.5). */
  approvalStatus: FeeStructureApprovalStatus
  approvedById: string | null
  approvedAt: string | null
  rejectionReason: string | null
  submittedAt: string | null
  createdAt: string
  updatedAt: string
}

export interface FeeStructureDetail extends FeeStructure {
  sessionName: string
  className: string | null
  items: FeeItem[]
}

export interface InvoiceItem {
  id: string
  invoiceId: string
  feeItemId: string | null
  feeHeadId: string | null
  description: string
  quantity: number
  unitAmount: number
  lineTotal: number
  createdAt: string
}

export interface Invoice {
  id: string
  invoiceNumber: string
  studentId: string
  sessionId: string
  termId: string | null
  issueDate: string
  dueDate: string | null
  subtotal: number
  discount: number
  tax: number
  total: number
  amountPaid: number
  balance: number
  status: InvoiceStatus
  kind: InvoiceKind
  notes: string | null
  createdById: string | null
  createdAt: string
  updatedAt: string
}

export type InvoiceKind = 'manual' | 'term_fees' | 'charge' | 'opening_balance'

export interface BillingRunRow {
  studentId: string
  studentName: string
  admissionNumber: string
  className: string | null
  totalKobo: number
  invoiceId?: string
  invoiceNumber?: string
  reason?: string
  /** Items left off and why (e.g. a uniform size not recorded). */
  warnings?: string[]
  /** The lines billed, or to be billed in a preview. */
  lines?: Array<{ description: string; section: FeeHeadSection | null; amountKobo: number }>
}

export interface BillingRunResult {
  /** Due date given to the bills (term runs fill in a default). */
  dueDate?: string | null
  dryRun: boolean
  created: BillingRunRow[]
  skipped: BillingRunRow[]
  failed: BillingRunRow[]
  totalKobo: number
}

export interface FamilyStatementLine {
  invoiceId: string
  invoiceNumber: string
  kind: InvoiceKind
  termId: string | null
  termName: string | null
  issueDate: string
  dueDate: string | null
  status: InvoiceStatus
  items: Array<{
    description: string
    quantity: number
    unitAmount: number
    lineTotal: number
    feeHeadId: string | null
  }>
  discount: number
  total: number
  amountPaid: number
  balance: number
}

export interface FamilyStatementChild {
  studentId: string
  studentName: string
  admissionNumber: string
  className: string | null
  broughtForwardKobo: number
  /** This term's charges before discounts. */
  currentChargesKobo: number
  currentDiscountKobo: number
  currentPaidKobo: number
  balanceKobo: number
  current: FamilyStatementLine[]
  earlierOpen: FamilyStatementLine[]
}

export interface FamilyStatement {
  familyId: string
  familyNumber: string
  familyName: string
  /**
   * Two or more registered pupils. A one-child household's bill carries
   * no family number or family wording.
   */
  isFamily: boolean
  address: string | null
  billTo: string[]
  sessionId: string | null
  sessionName: string | null
  termId: string | null
  termName: string | null
  generatedAt: string
  children: FamilyStatementChild[]
  /** This term's charges on the bill's rows, one column per child. */
  grid: Array<{
    section: FeeHeadSection
    label: string
    rows: Array<{ key: string; label: string; amounts: Record<string, number>; totalKobo: number }>
  }>
  totals: {
    broughtForwardKobo: number
    currentChargesKobo: number
    currentDiscountKobo: number
    currentPaidKobo: number
    balanceKobo: number
    pendingPaymentsKobo: number
  }
}

export interface FamilyPaymentAllocation {
  invoiceId: string
  invoiceNumber: string
  studentName: string
  amountKobo: number
  paymentId?: string
  paymentReference?: string
  status?: 'pending' | 'verified'
  error?: string
}

export interface FamilyPaymentResult {
  allocations: FamilyPaymentAllocation[]
  recordedKobo: number
  verified: boolean
  complete: boolean
}

export interface InvoiceListItem extends Invoice {
  studentName: string
  admissionNumber: string
  className: string | null
  sessionName: string
  termName: string | null
  overdue: boolean
}

export interface PaymentReceipt {
  id: string
  receiptNumber: string
  paymentId: string
  objectKey: string | null
  issuedById: string | null
  issuedAt: string
  createdAt: string
}

export interface InvoicePaymentSummary {
  id: string
  paymentReference: string
  amount: number
  method: PaymentMethod
  status: PaymentStatus
  paidAt: string | null
  createdAt: string
  receiptNumber: string | null
}

export interface InvoiceDetail extends InvoiceListItem {
  items: InvoiceItem[]
  payments: InvoicePaymentSummary[]
}

export interface Payment {
  id: string
  paymentReference: string
  invoiceId: string
  studentId: string
  amount: number
  method: PaymentMethod
  status: PaymentStatus
  providerReference: string | null
  idempotencyKey: string | null
  webhookPayload: string | null
  paidAt: string | null
  verifiedAt: string | null
  verifiedById: string | null
  refundedAt: string | null
  notes: string | null
  createdAt: string
  updatedAt: string
}

export interface PaymentListItem extends Payment {
  invoiceNumber: string
  studentName: string
  admissionNumber: string
  receiptNumber: string | null
}

export interface PaymentDetail extends PaymentListItem {
  receipt: PaymentReceipt | null
}

export interface PaymentTrackingSummary {
  pendingCount: number
  verifiedAmount: number
  refundedAmount: number
}

export type PaymentListResult = Paginated<PaymentListItem> & {
  summary: PaymentTrackingSummary
}

// --- Paystack online checkout (Phase 15) -----------------------------------
export interface PaystackConfigStatus {
  /** False when no PAYSTACK_SECRET_KEY is configured — UI hides checkout. */
  enabled: boolean
}

export interface PaystackInitializeResult {
  authorizationUrl: string
  reference: string
}

export interface PaystackVerifyResult {
  /** True when the payment is verified after this call (or already was). */
  verified: boolean
  /** True when the payment was already verified (idempotent replay). */
  alreadyVerified: boolean
  /** Raw gateway transaction status when verification did not happen. */
  gatewayStatus: string | null
  payment: PaymentDetail
}

/** GET /finance/bank-details — transfer info for the billing page. */
export interface OfficeBankDetails {
  bankName: string | null
  accountName: string | null
  accountNumber: string | null
}

// GET /finance/outstanding row — invoice + derived overdue flag.
export interface OutstandingRow {
  id: string
  invoiceNumber: string
  studentId: string
  studentName: string
  admissionNumber: string
  className: string | null
  sessionName: string
  termName: string | null
  issueDate: string
  dueDate: string | null
  total: number
  amountPaid: number
  balance: number
  status: InvoiceStatus
  overdue: boolean
}

// GET /finance/summary
export interface FinanceSummary {
  sessionId: string | null
  termId: string | null
  totalInvoiced: number
  totalCollected: number
  totalRefunded: number
  totalOutstanding: number
  invoicesByStatus: Record<InvoiceStatus, number>
  paymentsByMethod: {
    method: PaymentMethod
    count: number
    total: number
  }[]
}

// --- Maker-checker approvals (requirements §5.4 / §19.5) --------------------

export type FinanceApprovalType = 'payment_refund' | 'invoice_adjustment' | 'invoice_void'

export type FinanceApprovalStatus =
  | 'pending'
  | 'approved'
  | 'rejected'
  | 'cancelled'

export interface FinanceApprovalRequest {
  id: string
  type: FinanceApprovalType
  status: FinanceApprovalStatus
  paymentId: string | null
  invoiceId: string | null
  /** Refund value / adjustment write-off in kobo. */
  amount: number
  reason: string
  requestedById: string | null
  requestedAt: string
  decidedById: string | null
  decidedAt: string | null
  decisionNotes: string | null
  appliedAt: string | null
  createdAt: string
  updatedAt: string
}

/** POST /payments/{id}/refund — applied now or queued for a second person. */
export type PaymentRefundResult =
  | { requiresApproval: false; payment: PaymentDetail }
  | { requiresApproval: true; request: FinanceApprovalRequest }

/** POST /invoices/{id}/adjustments — applied now or queued for a second person. */
export type InvoiceAdjustmentResult =
  | { requiresApproval: false; invoice: InvoiceDetail }
  | { requiresApproval: true; request: FinanceApprovalRequest }

/** A void is applied at once, or sent to the owner when the bill is large. */
export type InvoiceVoidResult = InvoiceAdjustmentResult

// --- Scholarships & discounts (§5.4 / §16.1) --------------------------------

export type StudentDiscountType = 'scholarship' | 'sibling' | 'staff' | 'other'

export interface StudentDiscount {
  id: string
  studentId: string
  sessionId: string
  type: StudentDiscountType
  name: string
  /** Fixed amount in kobo; null when the discount is percentage-based. */
  amountKobo: number | null
  /** Percentage in basis points (10000 = 100%); null when amount-based. */
  percentBasisPoints: number | null
  isActive: boolean
  reason: string | null
  approvedById: string | null
  createdById: string | null
  createdAt: string
  updatedAt: string
}

export interface StudentDiscountWithStudent extends StudentDiscount {
  studentName: string
  admissionNumber: string | null
  sessionName: string
}

// --- Instalment plans (§5.4 / §19) ------------------------------------------

export type InstalmentStatus = 'pending' | 'partial' | 'paid'

export interface InvoiceInstalment {
  id: string
  invoiceId: string
  sequence: number
  amountKobo: number
  dueDate: string
  amountPaid: number
  status: InstalmentStatus
  createdAt: string
  updatedAt: string
}

export interface InstalmentPlanSummary {
  invoiceId: string
  totalKobo: number
  instalments: InvoiceInstalment[]
}

// ---------------------------------------------------------------------------
// Expanded financial reports (README §41, Phase 14D)
//
// All money fields are INTEGER kobo, consistent with the rest of the
// finance API. Invoices in scope: status issued / partially_paid /
// paid (drafts and voided are excluded).
// ---------------------------------------------------------------------------

/** Per-fee-purpose row. "Purpose" is the linked fee item name when the
 * invoice line was generated from a fee item, otherwise the free-text
 * line description. Collected/outstanding are allocated from
 * invoice-level payments proportionally to each line's share of the
 * invoice total (largest-remainder, exact to the kobo). */
export interface FinanceFeePurposeRow {
  purpose: string
  lineCount: number
  invoiceCount: number
  billed: number
  collected: number
  outstanding: number
}

/** Per-class row. Class is the student's ACTIVE enrollment for the
 * invoice session; students without one are grouped as
 * "Unassigned". */
export interface FinanceByClassRow {
  classId: string | null
  className: string
  invoiceCount: number
  studentCount: number
  billed: number
  collected: number
  outstanding: number
}

/** Per-term row. Invoices without a term are grouped as "Unassigned". */
export interface FinanceByTermRow {
  termId: string | null
  termName: string
  invoiceCount: number
  studentCount: number
  billed: number
  collected: number
  outstanding: number
}

export interface FinanceReportBase {
  filters: {
    sessionId: string | null
    termId: string | null
    classId: string | null
  }
  totals: {
    billed: number
    collected: number
    outstanding: number
    invoiceCount: number
  }
}

export interface FinanceFeePurposeReport extends FinanceReportBase {
  data: FinanceFeePurposeRow[]
}
export interface FinanceByClassReport extends FinanceReportBase {
  data: FinanceByClassRow[]
}
export interface FinanceByTermReport extends FinanceReportBase {
  data: FinanceByTermRow[]
}

// ---------------------------------------------------------------------------
// Admissions (README §20, Phase 9)
// ---------------------------------------------------------------------------
export type AdmissionStatus =
  | 'applied'
  | 'documents_submitted'
  | 'under_review'
  | 'assessment_scheduled'
  | 'assessed'
  | 'accepted'
  | 'rejected'
  | 'waitlisted'
  | 'admitted'
  | 'enrolled'
  | 'withdrawn'

export type AdmissionAssessmentType =
  | 'exam'
  | 'interview'
  | 'test'
  | 'other'
export type AdmissionAssessmentResult = 'pass' | 'fail' | 'consider'

export interface AdmissionApplication {
  id: string
  applicationNumber: string
  sessionId: string | null
  campusId: string | null
  intendedClassId: string | null
  enquirySource: string | null
  firstName: string
  lastName: string
  otherNames: string | null
  gender: Gender | null
  dateOfBirth: string | null
  nationality: string | null
  guardianName: string | null
  guardianPhone: string | null
  guardianEmail: string | null
  address: string | null
  status: AdmissionStatus
  previousSchool: string | null
  decisionNotes: string | null
  reviewedById: string | null
  reviewedAt: string | null
  decidedAt: string | null
  decidedById: string | null
  offerIssuedAt: string | null
  offerRespondedAt: string | null
  workflowVersion: number
  admittedStudentId: string | null
  createdAt: string
  updatedAt: string
}

export interface AdmissionApplicationListItem extends AdmissionApplication {
  applicantName: string
  sessionName: string | null
  className: string | null
  documentCount: number
  assessmentCount: number
}

export interface AdmissionDocument {
  id: string
  applicationId: string
  documentType: string
  objectKey: string
  fileName: string
  mimeType: string | null
  sizeBytes: number | null
  documentId: string | null
  checkStatus: 'pending' | 'verified' | 'rejected'
  verifiedById: string | null
  verifiedAt: string | null
  verificationNotes: string | null
  uploadedAt: string
}

export interface AdmissionAssessment {
  id: string
  applicationId: string
  title: string
  assessmentType: AdmissionAssessmentType | null
  scheduledAt: string | null
  score: string | null
  result: AdmissionAssessmentResult | null
  assessorId: string | null
  notes: string | null
  createdAt: string
  updatedAt: string
}

export type AdmissionOfferStatus =
  | 'draft'
  | 'issued'
  | 'accepted'
  | 'declined'
  | 'expired'
  | 'withdrawn'

export interface AdmissionGuardian {
  id: string
  applicationId: string
  firstName: string
  lastName: string
  otherNames: string | null
  relationship: string
  phone: string | null
  email: string | null
  address: string | null
  occupation: string | null
  isPrimary: boolean
  isEmergencyContact: boolean
  canViewAcademic: boolean
  canViewFinance: boolean
  canViewMedical: boolean
  canPickup: boolean
  canReceiveNotifications: boolean
  isActive: boolean
  createdAt: string
  updatedAt: string
}

export interface AdmissionOffer {
  id: string
  applicationId: string
  studentId: string | null
  status: AdmissionOfferStatus
  offerDocumentId: string | null
  acceptanceInvoiceId: string | null
  acceptanceFeeKobo: number
  offeredAt: string
  expiresAt: string
  respondedAt: string | null
  notes: string | null
  issuedById: string | null
  respondedById: string | null
  createdAt: string
  updatedAt: string
  /** Acceptance invoice summary, when one was issued. */
  invoiceNumber: string | null
  invoiceStatus: string | null
  invoiceTotalKobo: number | null
  invoiceBalanceKobo: number | null
}

export interface AdmissionOnboardingItem {
  id: string
  studentId: string
  applicationId: string | null
  itemType:
    | 'documents'
    | 'medical_form'
    | 'fees_plan'
    | 'uniform_books'
    | 'pickup_setup'
    | 'other'
  label: string
  status: 'pending' | 'in_progress' | 'completed' | 'waived'
  evidenceDocumentId: string | null
  verifiedById: string | null
  completedAt: string | null
  notes: string | null
  createdAt: string
  updatedAt: string
}

export type AdmissionIdCardStatus =
  | 'requested'
  | 'approved'
  | 'printed'
  | 'issued'
  | 'revoked'
  | 'expired'

export interface AdmissionIdCard {
  id: string
  cardNumber: string
  ownerType: 'student' | 'guardian' | 'staff'
  studentId: string | null
  parentId: string | null
  version: number
  documentId: string | null
  status: AdmissionIdCardStatus
  issuedAt: string | null
  expiresAt: string | null
  printedAt: string | null
  requestedById: string | null
  createdAt: string
  updatedAt: string
}

export interface StudentLifecycleEvent {
  id: string
  studentId: string
  enrollmentId: string | null
  fromStatus: StudentStatus | null
  toStatus: StudentStatus
  reason: string | null
  effectiveDate: string | null
  requestedById: string | null
  approvedById: string | null
  notes: string | null
  createdAt: string
}

export interface EnrolmentInvitation {
  email: string
  /** Set for phone invitations; they are accepted with an SMS code. */
  phone?: string | null
  role: 'parent' | 'student'
  token: string
  expiresAt: string
}

export interface AdmissionApplicationDetail extends AdmissionApplication {
  sessionName: string | null
  className: string | null
  documents: AdmissionDocument[]
  assessments: AdmissionAssessment[]
  guardians: AdmissionGuardian[]
  offer: AdmissionOffer | null
  onboardingItems: AdmissionOnboardingItem[]
}

export interface AdmissionEnrollResult {
  application: AdmissionApplicationDetail
  student: Student
  enrollment: StudentEnrollmentDetail
  parent: Parent | null
  admissionNumber: string
  guardians: AdmissionGuardian[]
  onboarding: AdmissionOnboardingItem[]
  idCards: AdmissionIdCard[]
  invitations: EnrolmentInvitation[]
}

// ---------------------------------------------------------------------------
// Communication (README §21, Phase 10)
// ---------------------------------------------------------------------------
export type AnnouncementStatus = 'draft' | 'scheduled' | 'published' | 'archived'
export type Audience = 'all' | 'staff' | 'teachers' | 'students' | 'parents' | 'admins'
export type NotificationStatus = 'unread' | 'read'
export type MessageDirection = 'inbound' | 'outbound'

export interface Announcement {
  id: string
  title: string
  body: string | null
  audience: Audience
  classId: string | null
  status: AnnouncementStatus
  scheduledFor: string | null
  authorId: string | null
  publishedAt: string | null
  createdAt: string
  updatedAt: string
}

export interface AnnouncementListItem extends Announcement {
  authorName: string | null
  /** Phase 4 typed targets; empty/absent = audience-only publication. */
  targets?: AnnouncementTarget[]
}

export type AnnouncementTargetType =
  | 'public'
  | 'all_parents'
  | 'class'
  | 'section'
  | 'department'
  | 'staff'
  | 'user'

export interface AnnouncementTarget {
  id: string
  announcementId: string
  targetType: AnnouncementTargetType
  targetId: string | null
  createdAt: string
}

// Contact inbox (Phase 18C) — staff-facing view of public form submissions.
export type ContactMessageStatus = 'new' | 'read' | 'archived'

export interface ContactMessage {
  id: string
  name: string
  email: string
  phone: string | null
  department: string | null
  subject: string
  body: string
  status: ContactMessageStatus
  createdAt: string
  readAt: string | null
}

export interface Notification {
  id: string
  userId: string
  type: string
  title: string
  body: string | null
  link: string | null
  status: NotificationStatus
  readAt: string | null
  createdAt: string
}

export interface NotificationDelivery {
  id: string
  notificationId: string | null
  channel: 'email' | 'sms' | 'push'
  recipientAddress: string
  provider: 'resend' | 'termii' | 'push'
  providerMessageId: string | null
  status: 'pending' | 'sent' | 'failed'
  sentAt: string | null
  errorMessage: string | null
  idempotencyKey: string | null
  createdAt: string
}

export interface NotificationListItem extends Notification {
  deliveries: NotificationDelivery[]
}

export interface Message {
  id: string
  senderId: string | null
  recipientId: string
  direction: MessageDirection
  subject: string | null
  body: string
  isRead: boolean
  readAt: string | null
  createdAt: string
}

export interface MessageListItem extends Message {
  senderName: string | null
  senderEmail: string | null
  recipientName: string | null
  recipientEmail: string | null
}

// ---------------------------------------------------------------------------
// Notification engine + helpdesk (Phase 4, spec §5.8)
// ---------------------------------------------------------------------------
export type NotificationChannel = 'in_app' | 'email' | 'sms' | 'push'

export type NotificationRequestStatus =
  | 'pending'
  | 'completed'
  | 'partial'
  | 'failed'

export interface NotificationRequest {
  id: string
  event: string
  template: string
  audience: Audience | null
  channels: NotificationChannel[]
  idempotencyKey: string
  sourceId: string | null
  status: NotificationRequestStatus
  recipientCount: number
  errorMessage: string | null
  createdAt: string
  processedAt: string | null
}

export interface PushSubscription {
  id: string
  userId: string
  userAgent: string | null
  expiresAt: string | null
  revokedAt: string | null
  createdAt: string
}

export type HelpdeskTicketKind =
  | 'complaint'
  | 'support'
  | 'request'
  | 'enquiry'

export type HelpdeskPriority = 'low' | 'normal' | 'high' | 'urgent'

export type HelpdeskStatus =
  | 'open'
  | 'in_progress'
  | 'awaiting_requester'
  | 'resolved'
  | 'closed'

export interface HelpdeskMessage {
  id: string
  ticketId: string
  authorUserId: string | null
  authorName: string | null
  body: string
  isInternal: boolean
  createdAt: string
}

export interface HelpdeskTicket {
  id: string
  kind: HelpdeskTicketKind
  subject: string
  requesterUserId: string
  requesterStudentId: string | null
  departmentId: string | null
  assigneeUserId: string | null
  priority: HelpdeskPriority
  status: HelpdeskStatus
  resolvedAt: string | null
  closedAt: string | null
  createdAt: string
  updatedAt: string
}

export interface HelpdeskTicketListItem extends HelpdeskTicket {
  requesterName: string | null
  requesterEmail: string | null
  assigneeName: string | null
  messageCount: number
}

export interface HelpdeskTicketDetail extends HelpdeskTicketListItem {
  messages: HelpdeskMessage[]
}

/**
 * One active guardian link and its per-child permissions (spec §7.3).
 * Resolved server-side from `student_parents`; never accepted from the
 * client. A guardian may hold different permissions per child.
 */
export interface GuardianChildLink {
  studentId: string
  relationship: string
  isPrimary: boolean
  canViewAcademic: boolean
  canViewFinance: boolean
  canViewMedical: boolean
  canPickup: boolean
  canReceiveNotifications: boolean
  activeFrom: string | null
  activeTo: string | null
}

export type GuardianCapability =
  | 'academic'
  | 'finance'
  | 'medical'
  | 'pickup'
  | 'notifications'

// ---------------------------------------------------------------------------
// Events & gallery (README §22, Phase 10)
// ---------------------------------------------------------------------------
export type EventStatus = 'draft' | 'published' | 'cancelled'

export interface SchoolEvent {
  id: string
  title: string
  description: string | null
  startsAt: string
  endsAt: string | null
  location: string | null
  audience: Audience
  status: string
  createdById: string | null
  createdAt: string
  updatedAt: string
}

export interface SchoolEventListItem extends SchoolEvent {
  createdByName: string | null
}

export interface GalleryAlbum {
  id: string
  title: string
  description: string | null
  coverObjectKey: string | null
  eventId: string | null
  isPublished: boolean
  createdById: string | null
  createdAt: string
  updatedAt: string
}

export interface GalleryAlbumListItem extends GalleryAlbum {
  imageCount: number
  videoCount: number
  eventName: string | null
}

/** Gallery media kind — photos and a dedicated video library (§4). */
export type GalleryMediaType = 'image' | 'video'

export interface GalleryImage {
  id: string
  albumId: string
  objectKey: string
  thumbObjectKey: string | null
  fileName: string
  mimeType: string | null
  sizeBytes: number | null
  mediaType: GalleryMediaType
  durationSeconds: number | null
  caption: string | null
  createdAt: string
}

export interface GalleryAlbumDetail extends GalleryAlbum {
  images: GalleryImage[]
  eventName: string | null
}

// ---------------------------------------------------------------------------
// Reports & audit (README §26/§27, Phase 11)
// ---------------------------------------------------------------------------
export interface AuditLog {
  id: string
  userId: string | null
  action: string
  resource: string
  resourceId: string | null
  description: string | null
  ipAddress: string | null
  userAgent: string | null
  metadata: string | null
  createdAt: string
}

export interface AuditLogListItem extends AuditLog {
  userName: string | null
  userEmail: string | null
}

export interface OverviewReport {
  studentsTotal: number
  studentsActive: number
  studentsArchived: number
  teachers: number
  parents: number
  staff: number
  classes: number
  sections: number
  subjects: number
  enrollmentsByStatus: Record<
    'active' | 'completed' | 'promoted' | 'repeated' | 'withdrawn',
    number
  >
  announcementsByStatus: Record<
    'draft' | 'scheduled' | 'published' | 'archived',
    number
  >
  eventsUpcoming: number
  eventsPast: number
  sessionId: string | null
  termId: string | null
}

export interface AttendanceReportClassRow {
  classId: string
  className: string
  present: number
  absent: number
  late: number
  excused: number
  total: number
  rate: string
}

export interface EnrollmentReportRow {
  classId: string
  className: string
  status:
    | 'active'
    | 'completed'
    | 'promoted'
    | 'repeated'
    | 'withdrawn'
  count: number
}

// Admissions pipeline report (README §27): one row per stage in
// workflow order, including stages with zero applications.
export interface AdmissionsPipelineRow {
  status:
    | 'applied'
    | 'documents_submitted'
    | 'under_review'
    | 'assessment_scheduled'
    | 'assessed'
    | 'accepted'
    | 'rejected'
    | 'waitlisted'
    | 'admitted'
    | 'enrolled'
    | 'withdrawn'
  count: number
}

export interface AdmissionsPipelineReport {
  data: AdmissionsPipelineRow[]
  total: number
  sessionId: string | null
  intendedClassId: string | null
}

// One row of the exam-scores grades export (long format).
export interface ExamScoreExportRow {
  admissionNumber: string | null
  studentName: string
  subjectCode: string | null
  subjectName: string
  maxScore: string
  score: string
  grade: string | null
}

// Multi-subject CSV bulk entry (Phase 16D): one result row per CSV line,
// with the resolved student/exam-subject context on success or the first
// validation error on failure.
export interface ExamScoreBulkRowResult {
  rowNumber: number
  admissionNumber: string
  subjectCode: string
  score: string
  ok: boolean
  error: string | null
  studentId: string | null
  studentName: string | null
  examSubjectId: string | null
  subjectName: string | null
  maxScore: string | null
  grade: string | null
}

export interface ExamScoreBulkResult {
  exam: {
    id: string
    name: string
    className: string
    status: string
  }
  rows: ExamScoreBulkRowResult[]
  summary: { total: number; valid: number; invalid: number }
  /** Set only by the commit endpoint (POST /exam-results/bulk). */
  committed?: number
}

// Aggregate backing the PDF audit certificate: totals + per-action
// breakdown for the certificate's filter window.
export interface AuditCertificateActionCount {
  action: string
  count: number
}

export interface AuditCertificateSummary {
  total: number
  byAction: AuditCertificateActionCount[]
  earliestAt: string | null
  latestAt: string | null
  filters: {
    dateFrom: string | null
    dateTo: string | null
    action: string | null
    resource: string | null
    userId: string | null
  }
}

// ---------------------------------------------------------------------------
// School settings (Phase 14A)
// ---------------------------------------------------------------------------

/** Settings every authenticated user may read (identity + branding). */
export interface SchoolPublicSettings {
  name: string
  motto: string | null
  address: string | null
  email: string | null
  phone: string | null
  logoKey: string | null
  primaryColor: string | null
  secondaryColor: string | null
}

/** Full school settings (admin only — adds bank + finance/academic). */
export interface SchoolSettings extends SchoolPublicSettings {
  currency: string | null
  bankName: string | null
  accountName: string | null
  accountNumber: string | null
  academicYearStartMonth: number | null
  // Finance policies (requirements §5.4 / §19.5)
  siblingDiscountPercent: number
  defaultInstalmentCount: number
  instalmentIntervalDays: number
  holdReportCardsForUnpaid: boolean
  attendanceParentNotifications: boolean
}

// ---------------------------------------------------------------------------
// Public website (Phase 18)
// ---------------------------------------------------------------------------

/**
 * GET /api/v1/public/school-settings — unauthenticated identity + branding
 * payload. Unlike {@link SchoolPublicSettings} it includes the bank
 * transfer details (fees page shows them only when populated) and replaces
 * the raw logo object key with the constant public streaming route URL.
 */
export interface PublicSiteSettings {
  name: string
  motto: string | null
  address: string | null
  email: string | null
  phone: string | null
  logoUrl: string | null
  primaryColor: string | null
  secondaryColor: string | null
  bankName: string | null
  accountName: string | null
  accountNumber: string | null
}

/**
 * GET /api/v1/public/stats — aggregate counts for the homepage statistics
 * strip. Counts of active/non-deleted rows only; no personal data.
 */
export interface PublicStats {
  students: number
  teachers: number
  classes: number
  subjects: number
}

// --- 18B content sections ---------------------------------------------------

/** GET /api/v1/public/news row — published, audience-all announcement. */
export interface PublicNewsItem {
  id: string
  title: string
  body: string | null
  publishedAt: string | null
}

/** GET /api/v1/public/events row — published, audience-all event. */
export interface PublicEvent {
  id: string
  title: string
  description: string | null
  startsAt: string
  endsAt: string | null
  location: string | null
}

/** GET /api/v1/public/gallery/albums row — published album, safe fields. */
export interface PublicAlbum {
  id: string
  title: string
  description: string | null
  imageCount: number
  /** Public streaming URL for the cover image; never an R2 object key. */
  coverUrl: string | null
  /** Set only when the linked event is itself published. */
  eventTitle: string | null
}

/** One image inside a published album (public streaming URLs only). */
export interface PublicImage {
  id: string
  url: string
  thumbUrl: string
  caption: string | null
  fileName: string
  mediaType: 'image' | 'video'
  durationSeconds?: number | null
}

/** GET /api/v1/public/gallery/albums/:id */
export interface PublicAlbumDetail extends PublicAlbum {
  images: PublicImage[]
}

/** GET /api/v1/public/academics — session/terms + class structure. */
export interface PublicAcademics {
  session: {
    id: string
    name: string
    startDate: string | null
    endDate: string | null
  } | null
  terms: {
    id: string
    name: string
    startDate: string | null
    endDate: string | null
    isCurrent: boolean
  }[]
  levels: {
    /** Null for classes without a level; the page labels that group. */
    name: string | null
    classes: {
      /** Class id is exposed so the public admissions wizard can offer a class select. */
      id: string
      name: string
      subjects: string[]
    }[]
  }[]
}

// --- 18E / Phase 8 CMS pages -------------------------------------------------

/**
 * GET /api/v1/public/pages/:slug — one published CMS page. `body` is
 * plain text/Markdown source; nothing about authors or workflow state is
 * exposed.
 */
export interface PublicCmsPage {
  slug: string
  title: string
  summary: string | null
  body: string
  seoTitle: string | null
  seoDescription: string | null
  publishedAt: string | null
  updatedAt: string
}

/** One published CMS page that opts into the public navigation. */
export interface PublicCmsNavItem {
  slug: string
  label: string
  sortOrder: number
}

/** One subject row in the public result checker (18D). */
export interface PublicResultSubject {
  subjectName: string
  totalScore: string
  maxScore: string
  percentage: string
  grade: string | null
}

/** GET /api/v1/public/results — published result, safe fields only. */
export interface PublicResult {
  studentName: string
  admissionNumber: string
  sessionName: string
  termName: string
  className: string
  subjects: PublicResultSubject[]
  totalScore: string
  averageScore: string
  overallGrade: string | null
}

// ---------------------------------------------------------------------------
// Teacher self-service (Phase 7)
// ---------------------------------------------------------------------------

/**
 * GET /api/v1/teachers/me — the teacher's landing payload. Aggregates
 * profile, assigned classes, today's timetable, pending submissions to
 * grade and recent announcements for the dashboard widget + /teachers/me
 * page. Built for the dashboard view; not a generic teacher record.
 */
export interface TeacherSelf {
  profile: {
    id: string
    staffNumber: string
    firstName: string
    lastName: string
    email: string | null
    phone: string | null
    specialization: string | null
    qualification: string | null
  }
  classes: TeacherClassAssignmentDetail[]
  todayTimetable: TimetableEntryDetail[]
  pendingSubmissionsCount: number
  recentAnnouncements: AnnouncementListItem[]
}

/**
 * GET /api/v1/teachers/me/students — one roster row for a student in one
 * of the caller's assigned classes. Includes the primary guardian's
 * contact so the teacher can reach families without traversing the
 * student detail page.
 */
export interface TeacherStudentRow {
  id: string
  admissionNumber: string
  firstName: string
  lastName: string
  status: string
  className: string | null
  sectionName: string | null
  guardianName: string | null
  guardianPhone: string | null
  guardianEmail: string | null
}

/**
 * GET /api/v1/teachers/me/to-grade — one row per assignment with the
 * count of submissions still awaiting review. Mirrors the admin
 * submissions list but pre-aggregated for the teacher's "to grade" queue.
 */
export interface TeacherAssignmentToGradeRow {
  assignmentId: string
  title: string
  className: string
  sectionName: string | null
  subjectName: string
  dueDate: string | null
  pendingCount: number
}

/**
 * One (exam, subject) aggregate row for GET /api/v1/teachers/me/
 * performance (Phase 16C). Scores are ×100 fixed-point integers
 * formatted as decimal strings; only rows covered by a published
 * result_publications entry for the exam's session/term/class are
 * included. class-level view: publications are matched without a
 * section filter, so a single published section unlocks the aggregate.
 */
export interface TeacherPerformanceRow {
  examId: string
  examName: string
  subjectId: string
  subjectName: string
  maxScore: string
  studentCount: number
  averageScore: string
  highestScore: string
  lowestScore: string
  gradeDistribution: { grade: string; count: number }[]
}

// ---------------------------------------------------------------------------
// Student self-service (Phase 8)
// ---------------------------------------------------------------------------

/**
 * GET /api/v1/students/me — the student's landing payload. Aggregates
 * profile, current active enrollment (class/section/session/term), today's
 * timetable, pending assignments (no submission yet / still in draft) and
 * recent announcements. Built for the dashboard view; not a generic
 * student record. Students never see another student's data — the
 * studentId is resolved server-side from the actor.
 */
export interface StudentSelf {
  profile: StudentSelfProfile
  activeEnrollment: StudentActiveEnrollment | null
  todayTimetable: TimetableEntryDetail[]
  pendingAssignments: AssignmentListItem[]
  recentAnnouncements: AnnouncementListItem[]
}

export interface StudentSelfProfile {
  id: string
  admissionNumber: string
  firstName: string
  lastName: string
  otherNames: string | null
  gender: string | null
  dateOfBirth: string | null
  status: string
  photoUrl: string | null
  // Convenience denormalised placement (README §13: historical
  // enrollment must still be read from student_enrollments).
  currentClassName: string | null
  currentSectionName: string | null
  // Primary guardian (read-only) — resolved via student_parents.is_primary.
  guardianFirstName: string | null
  guardianLastName: string | null
  guardianEmail: string | null
  guardianPhone: string | null
}

/**
 * The student's active enrollment in the current academic session, with
 * class/section/session/term names joined for dashboard display. Null
 * when the student has no active enrollment in the current session
 * (e.g. applicant, archived, between sessions).
 */
export interface StudentActiveEnrollment {
  classId: string
  className: string
  sectionId: string | null
  sectionName: string | null
  sessionId: string
  sessionName: string
  termId: string | null
  termName: string | null
  rollNumber: string | null
  enrollmentDate: string
}

/**
 * One published exam score surfaced on the student dashboard. Score and
 * max score are the ×100 fixed-point integers formatted as decimal
 * strings (e.g. "85.50"), matching /students/me/results.
 */
export interface StudentRecentScore {
  examId: string
  examName: string
  subjectId: string
  subjectName: string
  score: string
  maxScore: string
  grade: string | null
  enteredAt: string
}

/**
 * GET /api/v1/students/me/dashboard (Phase 16A) — the student-portal
 * landing payload: everything /students/me returns plus the full-week
 * timetable, recent published scores and the current-term attendance
 * summary. Scoping is identical to /students/me (server-resolved
 * student; never a client-supplied studentId).
 */
export interface StudentDashboard extends StudentSelf {
  weekTimetable: TimetableEntryDetail[]
  recentScores: StudentRecentScore[]
  attendanceSummary: StudentAttendanceSummary
  recentAttendanceDays: StudentAttendanceDay[]
}

// ---------------------------------------------------------------------------
// Parent self-service (Phase 9)
// ---------------------------------------------------------------------------

/**
 * GET /api/v1/parents/me — the parent's landing payload. Aggregates
 * profile, children with their current placement, recent announcements
 * and an outstanding-fees summary (count + total balance across all
 * children's invoices). Parents never see another family's data — the
 * parentId and child list are resolved server-side from the actor.
 */
export interface ParentSelf {
  profile: ParentSelfProfile
  children: ParentChildSummary[]
  recentAnnouncements: AnnouncementListItem[]
  fees: ParentFeesSummary
}

export interface ParentSelfProfile {
  id: string
  firstName: string
  lastName: string
  otherNames: string | null
  email: string | null
  phone: string | null
  gender: string | null
  occupation: string | null
  address: string | null
  photoUrl: string | null
}

/**
 * A child in the parent's dashboard list: student identity + current
 * placement (class/section) for quick navigation to results and
 * attendance. The studentId is the server-resolved link; the client
 * only passes it back to /parents/me/children/:studentId/* which
 * re-verifies the link before returning data.
 */
export interface ParentChildSummary {
  studentId: string
  admissionNumber: string
  firstName: string
  lastName: string
  otherNames: string | null
  gender: string | null
  status: string
  currentClassName: string | null
  currentSectionName: string | null
  relationship: string
  isPrimary: boolean
  /** Crèche to Primary 3: the parent looks after the child's login. */
  portalManagedByParent: boolean
  hasLogin: boolean
  /** The child's sign-in name; only for a login the parent manages. */
  childLogin: string | null
}

/** Outstanding-fees roll-up across all the parent's children. */
export interface ParentFeesSummary {
  outstandingInvoiceCount: number
  outstandingBalance: number
  overdueInvoiceCount: number
}

/**
 * One of the parent's children's teachers, deduped across class and
 * subject assignments (Phase 16B). `userId` is the linked login account
 * — the messaging composer needs it as the message recipient; it can be
 * null for a teacher without a user account (shown but not selectable).
 */
export interface ParentTeacherContact {
  teacherId: string
  userId: string | null
  name: string
  className: string
  subjectName: string | null
  isPrimaryTeacher: boolean
}

/**
 * GET /api/v1/parents/me/overview (Phase 16B) — per-child snapshot for
 * the parent-portal dashboard. `progress` is the child's current-term
 * result summary via getStudentResults (publication lock enforced:
 * nothing until published); `cumulativeAverage` is the mean of the
 * child's published report-card averages; `attendance` covers the
 * current session/term; `fees` is per-child (unlike the across-children
 * ParentFeesSummary on /parents/me).
 */
export interface ParentChildOverview {
  studentId: string
  name: string
  admissionNumber: string
  className: string | null
  progress: StudentResultSummary | null
  cumulativeAverage: string | null
  attendance: StudentAttendanceSummary
  fees: ParentFeesSummary
}

export interface ParentOverview {
  session: { id: string; name: string } | null
  term: { id: string; name: string } | null
  children: ParentChildOverview[]
}

// ---------------------------------------------------------------------------
// Security & safety (requirements §5.5 / §6.3 / §6.4 / §19)
// ---------------------------------------------------------------------------

export type GateDirection = 'in' | 'out'
export type GateMethod = 'scan' | 'manual'
export type StaffGatePersonType = 'teacher' | 'staff'
export type PickupAuthorizationStatus =
  | 'pending'
  | 'approved'
  | 'rejected'
  | 'revoked'
export type VisitorStatus = 'on_site' | 'departed'

/** Visitor pre-registration state (§5.5 / §6.3). */
export type VisitorPreRegistrationStatus =
  | 'expected'
  | 'checked_in'
  | 'cancelled'
  | 'no_show'
export type IncidentSeverity = 'low' | 'medium' | 'high' | 'critical'
export type IncidentStatus = 'open' | 'investigating' | 'resolved'
export type EmergencyType = 'fire' | 'lockdown' | 'medical' | 'other'
export type EmergencyStatus = 'active' | 'resolved'

export interface StaffGateLog {
  id: string
  personType: StaffGatePersonType
  teacherId: string | null
  staffProfileId: string | null
  direction: GateDirection
  method: GateMethod
  occurredAt: string
  recordedById: string | null
  notes: string | null
  createdAt: string
}

export interface StaffGateLogListItem extends StaffGateLog {
  personName: string
  staffNumber: string | null
  recordedByName: string | null
}

export interface StudentGateLog {
  id: string
  studentId: string
  direction: GateDirection
  method: GateMethod
  occurredAt: string
  recordedById: string | null
  pickupAuthorizationId: string | null
  notes: string | null
  createdAt: string
}

export interface StudentGateLogListItem extends StudentGateLog {
  studentName: string
  admissionNumber: string
  className: string | null
  recordedByName: string | null
  pickupPersonName: string | null
}

export interface PickupAuthorization {
  id: string
  studentId: string
  name: string
  relationship: string
  phone: string | null
  photoObjectKey: string | null
  idDocumentObjectKey: string | null
  status: PickupAuthorizationStatus
  isOneTime: boolean
  accessCode: string | null
  qrToken: string | null
  qrTokenExpiresAt: string | null
  validFrom: string | null
  validUntil: string | null
  createdById: string | null
  verifiedById: string | null
  verifiedAt: string | null
  notes: string | null
  createdAt: string
  updatedAt: string
}

export interface PickupAuthorizationItem extends PickupAuthorization {
  studentName: string
  admissionNumber: string
  createdByName: string | null
  verifiedByName: string | null
}

export interface VisitorLog {
  id: string
  visitorName: string
  phone: string | null
  organization: string | null
  purpose: string
  hostName: string | null
  badgeNumber: string | null
  photoObjectKey: string | null
  status: VisitorStatus
  checkInAt: string
  checkOutAt: string | null
  recordedById: string | null
  notes: string | null
  createdAt: string
  updatedAt: string
}

export interface VisitorLogItem extends VisitorLog {
  recordedByName: string | null
}

export interface IncidentReport {
  id: string
  title: string
  description: string
  severity: IncidentSeverity
  status: IncidentStatus
  occurredAt: string
  location: string | null
  studentId: string | null
  staffProfileId: string | null
  photoObjectKey: string | null
  reportedById: string | null
  escalated: boolean
  resolutionNotes: string | null
  resolvedAt: string | null
  createdAt: string
  updatedAt: string
}

export interface IncidentReportItem extends IncidentReport {
  studentName: string | null
  reportedByName: string | null
}

export interface EmergencyHeadcount {
  id: string
  emergencyAlertId: string
  classId: string
  teacherId: string | null
  expectedCount: number
  presentCount: number
  notes: string | null
  confirmedAt: string
  className?: string
}

export interface EmergencyAlert {
  id: string
  type: EmergencyType
  message: string
  status: EmergencyStatus
  startedById: string | null
  startedAt: string
  resolvedById: string | null
  resolvedAt: string | null
  createdAt: string
}

export interface EmergencyAlertItem extends EmergencyAlert {
  startedByName: string | null
  resolvedByName: string | null
  headcounts: EmergencyHeadcount[]
}

/** One person currently on campus (live emergency list). */
export interface CampusPresencePerson {
  id: string
  name: string
  detail: string | null
  since: string
}

export interface CampusPresence {
  generatedAt: string
  students: CampusPresencePerson[]
  staff: CampusPresencePerson[]
  visitors: CampusPresencePerson[]
  counts: { students: number; staff: number; visitors: number; total: number }
}

export interface SecurityOverview {
  today: string
  staffCheckedIn: number
  staffLate: number
  /** Staff whose last out-scan was before the official end time. */
  staffEarlyDepartures: number
  /** Sum of completed in→out hours today (2 dp). */
  staffHoursWorked: number
  studentsOnCampus: number
  visitorsOnSite: number
  openIncidents: number
  pendingPickupAuthorizations: number
  activeEmergency: EmergencyAlert | null
}

/** One row in the gate-vs-classroom attendance discrepancy report. */
export interface AttendanceCrossCheckRow {
  studentId: string
  studentName: string
  admissionNumber: string
  className: string | null
  attendanceStatus: 'present' | 'absent' | 'late' | 'excused' | null
  scannedIn: boolean
}

/**
 * Gate log versus classroom attendance (§6.3 / §19.5). Two independent
 * records of the same fact; the mismatches are the safety signal.
 */
export interface AttendanceGateCrossCheck {
  date: string
  studentsScannedIn: number
  attendanceRecords: number
  /** Scanned in at the gate but marked absent in class. */
  onCampusNotInClass: AttendanceCrossCheckRow[]
  /** Marked present/late in class but never scanned in. */
  inClassNotScanned: AttendanceCrossCheckRow[]
  /** Scanned in but no class has marked attendance yet. */
  scannedNoAttendance: AttendanceCrossCheckRow[]
}

// ---------------------------------------------------------------------------
// Phase 26 — visitor pre-registration (§5.5 / §6.3)
// ---------------------------------------------------------------------------

export interface VisitorPreRegistration {
  id: string
  visitorName: string
  phone: string | null
  organization: string | null
  purpose: string
  hostName: string
  expectedAt: string
  expectedUntil: string | null
  status: VisitorPreRegistrationStatus
  referenceCode: string
  visitorLogId: string | null
  notes: string | null
  createdById: string | null
  createdAt: string
  updatedAt: string
}

export interface VisitorPreRegistrationItem
  extends VisitorPreRegistration {
  createdByName: string | null
}

// ---------------------------------------------------------------------------
// Phase 26 — pick-up QR credential (§5.5)
// ---------------------------------------------------------------------------

export interface PickupQrCredential {
  authorizationId: string
  studentName: string
  personName: string
  token: string
  /** PNG data URL rendered server-side. */
  qrDataUrl: string
  expiresAt: string | null
}

// ---------------------------------------------------------------------------
// Phase 26 — emergency parent broadcast (§6)
// ---------------------------------------------------------------------------

export interface EmergencyParentNotificationResult {
  alertId: string
  recipients: number
  notificationsCreated: number
  notifiedAt: string
}

// ---------------------------------------------------------------------------
// Phase 26 — staff leave + hours reconciliation (§6 / §17)
// ---------------------------------------------------------------------------

export type StaffLeaveType =
  | 'annual'
  | 'sick'
  | 'maternity'
  | 'compassionate'
  | 'unpaid'
  | 'other'
export type StaffLeaveStatus = 'pending' | 'approved' | 'rejected' | 'cancelled'

export interface StaffLeaveRequest {
  id: string
  personType: 'teacher' | 'staff'
  teacherId: string | null
  staffProfileId: string | null
  requestedById: string | null
  leaveType: StaffLeaveType
  startDate: string
  endDate: string
  days: number
  reason: string
  status: StaffLeaveStatus
  decidedById: string | null
  decidedAt: string | null
  decisionNotes: string | null
  createdAt: string
  updatedAt: string
}

export interface StaffLeaveRequestItem extends StaffLeaveRequest {
  personName: string
  staffNumber: string | null
  requestedByName: string | null
  decidedByName: string | null
}

/** One person's gate-derived hours for a period. */
export interface StaffHoursRow {
  personType: 'teacher' | 'staff'
  personId: string
  personName: string
  staffNumber: string | null
  daysPresent: number
  hoursWorked: number
  lateMinutes: number
  earlyDepartureMinutes: number
  approvedLeaveDays: number
  /** Days present where no approved leave covers an absence. */
  unexplainedAbsences: number
}

export interface StaffHoursReconciliation {
  from: string
  to: string
  rows: StaffHoursRow[]
}

// ---------------------------------------------------------------------------
// Phase 26 — transcripts (§3 / §6)
// ---------------------------------------------------------------------------

export interface TranscriptSubjectRow {
  subjectId: string
  subjectName: string
  subjectCode: string | null
  score: number | null
  maxScore: number | null
  grade: string | null
  remark: string | null
}

export interface TranscriptTermRow {
  termId: string | null
  termName: string
  sessionId: string
  sessionName: string
  className: string
  subjects: TranscriptSubjectRow[]
  average: number | null
  position: number | null
}

export interface StudentTranscript {
  student: {
    id: string
    admissionNumber: string
    firstName: string
    lastName: string
    currentClassName: string | null
  }
  terms: TranscriptTermRow[]
  cumulativeAverage: number | null
  generatedAt: string
}

// ---------------------------------------------------------------------------
// Phase 26 — owner operations dashboard (§3 / §5)
// ---------------------------------------------------------------------------

/** What the one-off books correction found, or recorded. */
export interface LedgerRepairResult {
  dryRun: boolean
  charges: { count: number; kobo: number }
  payments: { count: number; kobo: number }
  voids: { count: number; kobo: number }
}

/** One staff member's money activity on one day (owner's cash report). */
export interface DailyCashPerson {
  userId: string
  name: string
  recordedCount: number
  recordedKobo: number
  cashRecordedKobo: number
  confirmedCount: number
  confirmedKobo: number
  /** Payments this person confirmed that they had also recorded. */
  selfConfirmedCount: number
  voidCount: number
}

export interface DailyCashReport {
  date: string
  people: DailyCashPerson[]
  totals: {
    recordedCount: number
    recordedKobo: number
    byMethod: Record<string, number>
    confirmedCount: number
    confirmedKobo: number
    onlineConfirmedKobo: number
    refundedCount: number
    refundedKobo: number
    voidCount: number
  }
  cashAwaitingConfirmation: { count: number; kobo: number }
}

export interface OwnerDashboard {
  asOf: string
  enrolment: {
    totalActive: number
    byStatus: Array<{ status: string; count: number }>
    byClass: Array<{ className: string; count: number }>
    applicationsPending: number
  }
  finance: {
    billedKobo: number
    collectedKobo: number
    outstandingKobo: number
    overdueInvoices: number
    refundsPendingApproval: number
  }
  staffing: {
    activeTeachers: number
    activeStaff: number
    checkedInToday: number
    lateToday: number
    onApprovedLeaveToday: number
  }
  safety: {
    studentsOnCampus: number
    openIncidents: number
    activeEmergency: EmergencyAlert | null
    expiringDocuments: number
  }
  academic: {
    publishedResults: number
    pendingModeration: number
  }
}

// ---------------------------------------------------------------------------
// Shared approvals (Phase 3)
// ---------------------------------------------------------------------------
export type ApprovalRequestLifecycle =
  | 'pending'
  | 'approved'
  | 'rejected'
  | 'cancelled'
export type ApprovalStepLifecycle = 'pending' | 'approved' | 'rejected' | 'skipped'

export interface ApprovalRequestSummary {
  id: string
  status: ApprovalRequestLifecycle
  resourceType: string
  resourceId: string
  requestKind: string
  requestedBy: string
  requestedByName: string | null
  requestedAt: string
  completedAt: string | null
  currentRoleSlug: string | null
}

export interface ApprovalRequestDetail {
  request: {
    id: string
    status: ApprovalRequestLifecycle
    requestedBy: string
    resourceType: string
    resourceId: string
    requestKind: string
    payloadHash: string
    requestedAt: string
    completedAt: string | null
  }
  steps: {
    id: string
    sequence: number
    requiredRoleSlug: string
    status: ApprovalStepLifecycle
    decidedBy: string | null
    decidedAt: string | null
    notes: string | null
  }[]
}

// ---------------------------------------------------------------------------
// Finance operations (Phase 5)
// ---------------------------------------------------------------------------
export type LedgerAccountType =
  | 'asset'
  | 'liability'
  | 'equity'
  | 'income'
  | 'expense'

export interface LedgerAccount {
  id: string
  code: string
  name: string
  type: LedgerAccountType
  description: string | null
  isActive: boolean
  createdAt: string
  updatedAt: string
}

export interface LedgerAccountBalance extends LedgerAccount {
  debitKobo: number
  creditKobo: number
  balanceKobo: number
}

export interface TrialBalance {
  accounts: LedgerAccountBalance[]
  totals: {
    debitKobo: number
    creditKobo: number
    balanced: boolean
  }
}

export interface LedgerEntryRow {
  id: string
  transactionId: string
  postedAt: string
  sourceType: string
  sourceId: string | null
  memo: string | null
  accountId: string
  accountCode: string
  accountName: string
  debitKobo: number
  creditKobo: number
}

export type RefundStatus =
  | 'pending'
  | 'approved'
  | 'rejected'
  | 'processed'
  | 'cancelled'

export interface PaymentRefundRequest {
  id: string
  paymentId: string
  invoiceId: string
  paymentReference: string
  studentName: string
  amountKobo: number
  reason: string
  status: RefundStatus
  approvalRequestId: string | null
  requestedById: string | null
  requestedAt: string
  decidedById: string | null
  decidedAt: string | null
  processedAt: string | null
  decisionNotes: string | null
  createdAt: string
  updatedAt: string
}

export type AgeingBucket = 'current' | '1_30' | '31_60' | '61_90' | '90_plus'

export interface AgeingReport {
  asOf: string
  buckets: Record<AgeingBucket, number>
  totalKobo: number
  invoiceCount: number
  rows: {
    invoiceId: string
    invoiceNumber: string
    studentId: string
    studentName: string
    dueDate: string | null
    balanceKobo: number
    bucket: AgeingBucket
  }[]
}

export interface Vendor {
  id: string
  name: string
  contactName: string | null
  email: string | null
  phone: string | null
  address: string | null
  notes: string | null
  isActive: boolean
  createdAt: string
  updatedAt: string
}

export interface ExpenseCategory {
  id: string
  name: string
  description: string | null
  isActive: boolean
  createdAt: string
  updatedAt: string
}

export type ExpenseStatus =
  | 'draft'
  | 'submitted'
  | 'approved'
  | 'rejected'
  | 'paid'
  | 'void'

export interface Expense {
  id: string
  expenseNumber: string
  vendorId: string | null
  vendorName: string | null
  categoryId: string | null
  categoryName: string | null
  expenseDate: string
  description: string
  amountKobo: number
  status: ExpenseStatus
  approvalRequestId: string | null
  submittedById: string | null
  submittedAt: string | null
  approvedById: string | null
  approvedAt: string | null
  rejectionReason: string | null
  paidAt: string | null
  paidById: string | null
  paymentMethod: PaymentMethod | null
  paymentReference: string | null
  notes: string | null
  createdById: string | null
  createdAt: string
  updatedAt: string
}

export type BudgetStatus =
  | 'draft'
  | 'submitted'
  | 'approved'
  | 'rejected'
  | 'locked'

export interface BudgetLine {
  id: string
  budgetId: string
  categoryId: string | null
  categoryName: string | null
  description: string
  plannedKobo: number
  createdAt: string
  updatedAt: string
}

export interface Budget {
  id: string
  sessionId: string
  sessionName: string
  name: string
  status: BudgetStatus
  totalKobo: number
  approvalRequestId: string | null
  submittedById: string | null
  submittedAt: string | null
  approvedById: string | null
  approvedAt: string | null
  rejectionReason: string | null
  notes: string | null
  createdById: string | null
  createdAt: string
  updatedAt: string
  lines?: BudgetLine[]
}

export interface BudgetVarianceReport {
  budgetId: string
  plannedKobo: number
  actualKobo: number
  varianceKobo: number
  rows: {
    categoryId: string | null
    categoryName: string
    plannedKobo: number
    actualKobo: number
    varianceKobo: number
  }[]
}

export interface BankAccount {
  id: string
  name: string
  bankName: string
  accountNumber: string
  ledgerAccountId: string | null
  isActive: boolean
  createdAt: string
  updatedAt: string
}

export type BankStatementStatus = 'open' | 'closed'
export type BankLineStatus = 'unmatched' | 'matched' | 'ignored'

export interface BankStatement {
  id: string
  bankAccountId: string
  bankAccountName: string
  periodStart: string
  periodEnd: string
  openingBalanceKobo: number
  closingBalanceKobo: number
  status: BankStatementStatus
  closedAt: string | null
  closedById: string | null
  notes: string | null
  createdById: string | null
  createdAt: string
  updatedAt: string
}

export interface BankStatementLine {
  id: string
  statementId: string
  lineDate: string
  description: string
  amountKobo: number
  reference: string | null
  status: BankLineStatus
  matchedPaymentId: string | null
  matchedExpenseId: string | null
  matchedAt: string | null
  matchedById: string | null
  createdAt: string
  updatedAt: string
}

export interface ReconciliationSummary {
  statementId: string
  status: BankStatementStatus
  openingBalanceKobo: number
  closingBalanceKobo: number
  matchedInKobo: number
  matchedOutKobo: number
  unmatchedCount: number
  expectedClosingKobo: number
  differenceKobo: number
  reconciled: boolean
  lines: BankStatementLine[]
}

/** Outcome of a bank statement CSV import (Finance controls). */
export interface BankImportResult {
  parsed: number
  imported: number
  skippedDuplicates: number
  autoMatched: number
  unmatched: number
}

export type SalaryComponentType = 'earning' | 'deduction'

export interface SalaryComponent {
  id: string
  name: string
  type: SalaryComponentType
  amountKobo: number
  isActive: boolean
  description: string | null
  createdAt: string
  updatedAt: string
}

export interface StaffSalary {
  id: string
  staffProfileId: string
  staffName: string
  staffNumber: string
  baseSalaryKobo: number
  effectiveFrom: string
  effectiveTo: string | null
  isActive: boolean
  notes: string | null
  createdAt: string
  updatedAt: string
}

export type PayrollRunStatus =
  | 'draft'
  | 'submitted'
  | 'approved'
  | 'paid'
  | 'cancelled'

export interface PayrollRun {
  id: string
  periodMonth: string
  sessionId: string | null
  status: PayrollRunStatus
  grossKobo: number
  deductionsKobo: number
  netKobo: number
  approvalRequestId: string | null
  submittedById: string | null
  submittedAt: string | null
  approvedById: string | null
  approvedAt: string | null
  paidAt: string | null
  paidById: string | null
  paymentMethod: PaymentMethod | null
  notes: string | null
  createdById: string | null
  createdAt: string
  updatedAt: string
  items?: PayrollItem[]
}

export interface PayrollItem {
  id: string
  runId: string
  staffProfileId: string
  staffName: string
  staffNumber: string
  baseKobo: number
  allowancesKobo: number
  deductionsKobo: number
  netKobo: number
  notes: string | null
  createdAt: string
}

/** One salaried staff line in the payroll-to-gate reconciliation. */
export interface PayrollGateReconciliationRow {
  staffProfileId: string
  staffName: string
  staffNumber: string
  netKobo: number
  gateDays: number
  flagged: boolean
}

/** Payroll-to-gate attendance reconciliation for one monthly run. */
export interface PayrollGateReconciliation {
  runId: string
  periodMonth: string
  monthStart: string
  monthEnd: string
  items: PayrollGateReconciliationRow[]
  gateOnly: PayrollGateReconciliationRow[]
  missingGateRecords: number
  unpaidGateActivity: number
}

export type PayslipStatus = 'draft' | 'issued' | 'void'

export interface Payslip {
  id: string
  payslipNumber: string
  runId: string
  payrollItemId: string
  staffProfileId: string
  staffName: string
  periodMonth: string
  grossKobo: number
  deductionsKobo: number
  netKobo: number
  status: PayslipStatus
  objectKey: string | null
  issuedById: string | null
  issuedAt: string | null
  createdAt: string
}

// ---------------------------------------------------------------------------
// Website CMS (Phase 8)
// ---------------------------------------------------------------------------

export type CmsPageStatus = 'draft' | 'scheduled' | 'published' | 'archived'

/** One editable CMS page (staff view — includes lifecycle metadata). */
export interface CmsPage {
  id: string
  slug: string
  title: string
  summary: string | null
  body: string
  seoTitle: string | null
  seoDescription: string | null
  status: CmsPageStatus
  publishedAt: string | null
  scheduledFor: string | null
  version: number
  showInNav: boolean
  navLabel: string | null
  sortOrder: number
  createdById: string | null
  updatedById: string | null
  publishedById: string | null
  createdAt: string
  updatedAt: string
}

/** List row: the page plus the editor's display name. */
export interface CmsPageListItem extends CmsPage {
  updatedByName: string | null
}

/** One append-only snapshot in the page's version history. */
export interface CmsPageVersion {
  id: string
  pageId: string
  version: number
  title: string
  summary: string | null
  body: string
  seoTitle: string | null
  seoDescription: string | null
  status: CmsPageStatus
  createdById: string | null
  createdByName: string | null
  createdAt: string
}

// ---------------------------------------------------------------------------
// Phase 9 — staged CSV imports and encrypted backup drill
// ---------------------------------------------------------------------------

export type ImportJobStatus =
  | 'validated'
  | 'committed'
  | 'rolled_back'
  | 'failed'

export type ImportRowStatus = 'valid' | 'error' | 'committed' | 'rolled_back'

/** One staging row with its validation outcome. */
export interface ImportJobRow {
  id: string
  rowNumber: number
  status: ImportRowStatus
  /** Original CSV record as read from the file. */
  raw: Record<string, string>
  /** Normalized payload (null when the row failed validation). */
  normalized: Record<string, unknown> | null
  errors: string[]
  createdRecordId: string | null
}

export interface ImportJob {
  id: string
  target: 'students'
  filename: string
  status: ImportJobStatus
  sourceChecksum: string
  totalRows: number
  validRows: number
  errorRows: number
  committedRows: number
  createdById: string | null
  createdByName: string | null
  note: string | null
  /** Phase 4: where the batch places pupils. */
  sessionId: string | null
  sessionName: string | null
  termId: string | null
  termName: string | null
  /** What the batch will make (or made), worked out when it was staged. */
  summary: ImportBatchSummary | null
  /** Spreadsheet columns that are not in the template and were ignored. */
  ignoredColumns: string[]
  /** Counts of records the commit created. */
  created: ImportCreatedCounts | null
  /** Why a commit stopped part-way, when status is `failed`. */
  failure: string | null
  committedAt: string | null
  rolledBackAt: string | null
  createdAt: string
  updatedAt: string
}

export interface ImportBatchSummary {
  total: number
  valid: number
  errors: number
  /** Households that become families (two or more registered pupils). */
  newFamilies: number
  existingFamilies: number
  /** One-child households: kept as records, not families. Absent on older batches. */
  oneChildHouseholds?: number
  newGuardians: number
  existingGuardians: number
  placed: number
  openingBalanceKobo: number
  withBalance: number
}

export interface ImportCreatedCounts {
  pupils: number
  families: number
  guardians: number
  enrolments: number
  openingBalances: number
}

export interface ImportJobDetail extends ImportJob {
  rows: ImportJobRow[]
}

export interface ImportErrorReportRow {
  rowNumber: number
  errors: string[]
  raw: Record<string, string>
}

/** Downloadable error report for a batch that failed review or commit. */
export interface ImportErrorReport {
  jobId: string
  filename: string
  status: ImportJobStatus
  totalRows: number
  validRows: number
  errorRows: number
  errors: ImportErrorReportRow[]
}

export type BackupRunStatus = 'completed' | 'verified' | 'failed'
export type BackupTrigger = 'manual' | 'scheduled'

export interface BackupRun {
  id: string
  status: BackupRunStatus
  trigger: BackupTrigger
  objectKey: string
  sizeBytes: number
  checksum: string
  contentChecksum: string
  tableCount: number
  tableCounts: Record<string, number>
  generatedAt: string
  completedAt: string | null
  verifiedAt: string | null
  note: string | null
  error: string | null
  createdById: string | null
  createdByName: string | null
  createdAt: string
}

/** Restore evidence produced by decrypting and counting a backup. */
export interface BackupDrillEvidence {
  runId: string
  objectKey: string
  checksumMatches: boolean
  contentChecksumMatches: boolean
  tableCountMatches: boolean
  sizeBytes: number
  generatedAt: string
  tables: Array<{ name: string; rows: number; expectedRows: number }>
  verifiedAt: string
}

// ---------------------------------------------------------------------------
// Phase 6 — HR contracts (§6 / §17)
// ---------------------------------------------------------------------------

export type StaffContractType =
  | 'permanent'
  | 'fixed_term'
  | 'part_time'
  | 'probation'
  | 'internship'
  | 'volunteer'
export type StaffContractStatus =
  | 'draft'
  | 'pending_approval'
  | 'active'
  | 'rejected'
  | 'terminated'
  | 'expired'

export interface StaffContract {
  id: string
  personType: 'teacher' | 'staff'
  teacherId: string | null
  staffProfileId: string | null
  contractNumber: string
  contractType: StaffContractType
  jobTitle: string
  department: string | null
  startDate: string
  endDate: string | null
  salaryAmount: number
  currency: string
  status: StaffContractStatus
  terms: string | null
  signedAt: string | null
  approvedById: string | null
  approvedAt: string | null
  rejectedReason: string | null
  terminatedAt: string | null
  terminationReason: string | null
  createdById: string | null
  createdAt: string
  updatedAt: string
}

export interface StaffContractItem extends StaffContract {
  personName: string
  staffNumber: string | null
  approvedByName: string | null
  createdByName: string | null
}

// ---------------------------------------------------------------------------
// Phase 6 — gate devices and offline sync (§5.5 / §6.3)
// ---------------------------------------------------------------------------

export type GateDeviceStatus = 'active' | 'revoked'

/** Public device view — the token hash never leaves the server. */
export interface GateDevice {
  id: string
  name: string
  location: string | null
  serialNumber: string | null
  status: GateDeviceStatus
  tokenPrefix: string
  lastSeenAt: string | null
  registeredById: string | null
  registeredByName: string | null
  createdAt: string
  updatedAt: string
}

/** Registration response: the plaintext token is returned exactly once. */
export interface GateDeviceRegistration {
  device: GateDevice
  token: string
}

export type GateSyncEventType = 'student_gate' | 'staff_gate'
export type GateSyncEventStatus =
  | 'accepted'
  | 'conflict'
  | 'rejected'
  | 'duplicate'

export interface GateSyncEventRecord {
  id: string
  deviceId: string
  clientEventId: string
  eventType: GateSyncEventType
  status: GateSyncEventStatus
  direction: 'in' | 'out'
  method: 'scan' | 'manual'
  staffPersonType: 'teacher' | 'staff' | null
  studentId: string | null
  teacherId: string | null
  staffProfileId: string | null
  occurredAt: string
  reason: string | null
  processedAt: string
  createdAt: string
}

/** Per-event result returned to the syncing device. */
export interface GateSyncEventResult {
  clientEventId: string
  status: GateSyncEventStatus
  reason: string | null
}

export interface GateSyncResult {
  deviceId: string
  received: number
  accepted: number
  conflicts: number
  rejected: number
  duplicates: number
  processedAt: string
  events: GateSyncEventResult[]
}
