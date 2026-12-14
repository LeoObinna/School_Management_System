/**
 * Seed catalog — pure data describing the initial RBAC setup.
 *
 * Permission slugs are the canonical list from README §8. Keeping this
 * as plain data (no DB imports) lets us unit-test role/permission
 * consistency and reuse it from the seed runner.
 */

// Canonical permission slugs (README §8). Groups are derived from the
// segment before the first dot purely for display/filtering.
export const PERMISSION_SLUGS = [
  'dashboard.view',
  'school.settings.view',
  'school.settings.update',
  'users.view',
  'users.create',
  'users.update',
  'users.delete',
  'roles.view',
  'roles.manage',
  'students.view',
  'students.create',
  'students.update',
  'students.delete',
  'students.archive',
  'students.export',
  'parents.view',
  'parents.create',
  'parents.update',
  'parents.link_children',
  'teachers.view',
  'teachers.create',
  'teachers.update',
  'teachers.delete',
  'staff.view',
  'staff.create',
  'staff.update',
  'staff.delete',
  'staff.leave.request',
  'staff.leave.manage',
  'academic_sessions.view',
  'academic_sessions.manage',
  'terms.view',
  'terms.manage',
  'classes.view',
  'classes.manage',
  'sections.view',
  'sections.manage',
  'subjects.view',
  'subjects.manage',
  'class_subjects.manage',
  'teacher_assignments.manage',
  'enrollments.view',
  'enrollments.create',
  'enrollments.update',
  'attendance.view',
  'attendance.mark',
  'attendance.update',
  'attendance.approve',
  'attendance.export',
  'assignments.view',
  'assignments.create',
  'assignments.update',
  'assignments.delete',
  'lesson_notes.view',
  'lesson_notes.manage',
  'newsletter.view',
  'newsletter.manage',
  'submissions.view',
  'submissions.create',
  'submissions.grade',
  'resources.view',
  'resources.manage',
  'exams.view',
  'exams.create',
  'exams.update',
  'exam_results.view',
  'exam_results.enter',
  'exam_results.update',
  'exam_results.submit',
  'exam_results.approve',
  'exam_results.publish',
  'report_cards.view',
  'report_cards.generate',
  'report_cards.publish',
  'fees.view',
  'fees.manage_structure',
  'fees.approve',
  'fees.discounts.manage',
  'invoices.view',
  'invoices.create',
  'invoices.update',
  'invoices.instalments.manage',
  'payments.view',
  'payments.record',
  'payments.verify',
  'payments.refund',
  'payments.approve',
  'receipts.view',
  'receipts.generate',
  'finance.export',
  'admissions.view',
  'admissions.create',
  'admissions.update',
  'admissions.review',
  'admissions.approve',
  'admissions.reject',
  'admissions.documents.view',
  'admissions.documents.manage',
  'admissions.documents.verify',
  'admissions.guardians.manage',
  'admissions.offers.manage',
  'admissions.onboarding.manage',
  'id_cards.view',
  'id_cards.manage',
  'timetable.view',
  'timetable.manage',
  'announcements.view',
  'announcements.create',
  'announcements.update',
  'announcements.publish',
  'notifications.view',
  'messages.view',
  'messages.send',
  'contact_messages.view',
  'events.view',
  'events.manage',
  'gallery.view',
  'gallery.manage',
  'documents.view',
  'documents.manage',
  'documents.approve',
  'inventory.view',
  'inventory.manage',
  'security.view',
  'security.gate.manage',
  'security.student_gate.manage',
  'security.pickup.manage',
  'security.pickup.request',
  'security.visitors.manage',
  'security.incidents.report',
  'security.incidents.manage',
  'security.emergency.manage',
  'security.emergency.respond',
  'reports.view',
  'reports.export',
  'audit_logs.view',
  // Phase 27 / Phase 1 foundation
  'users.invite',
  'campuses.view',
  'campuses.manage',
  'departments.view',
  'departments.manage',
  'approvals.view',
  'approvals.decide',
  'calendar.view',
  'calendar.manage',
  'report_card_templates.view',
  'report_card_templates.manage',
  'mfa.manage',
  // Phase 28+ groundwork (granted progressively as modules land)
  'staff.contracts.view',
  'staff.contracts.manage',
  'staff.contracts.approve',
  'staff.appraisals.view',
  'staff.appraisals.manage',
  'staff.recruitment.view',
  'staff.recruitment.manage',
  'staff.substitutes.manage',
  'payroll.view',
  'payroll.manage',
  'payroll.approve',
  'expenses.view',
  'expenses.manage',
  'vendors.manage',
  'budgets.view',
  'budgets.manage',
  'budgets.approve',
  'reconciliation.view',
  'reconciliation.manage',
  'helpdesk.view',
  'helpdesk.create',
  'helpdesk.manage',
  'cms.view',
  'cms.manage',
  'cms.publish',
  'imports.manage',
  'backup.manage',
  'custody.view',
  'custody.manage',
  'consent.view',
  'consent.manage',
  'documents.retention.manage',
  'gate.devices.manage',
  'security.custody_alert.view',
] as const

export type PermissionSlug = (typeof PERMISSION_SLUGS)[number]

export interface PermissionSeed {
  slug: PermissionSlug
  name: string
  group: string
}

function humanize(slug: string): string {
  return slug
    .split('.')
    .map((part) =>
      part
        .split('_')
        .map((word) => word.charAt(0).toUpperCase() + word.slice(1))
        .join(' '),
    )
    .join(' › ')
}

export const PERMISSIONS: PermissionSeed[] = PERMISSION_SLUGS.map((slug) => ({
  slug,
  name: humanize(slug),
  group: slug.split('.')[0] ?? '',
}))

// ---------------------------------------------------------------------------
// Roles (README §7)
// ---------------------------------------------------------------------------
export interface RoleSeed {
  slug:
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
  name: string
  description: string
  isSystem: boolean
}

export const ROLES: RoleSeed[] = [
  {
    slug: 'super_admin',
    name: 'Super Admin',
    description:
      'System-level operator: roles, permissions, settings, integrations, storage and audit logs.',
    isSystem: true,
  },
  {
    slug: 'admin',
    name: 'Admin',
    description:
      'Broad school operations across people, academics, admissions, attendance, results, finance and communications.',
    isSystem: true,
  },
  {
    slug: 'owner',
    name: 'Owner / Proprietor',
    description:
      'Oversight and approvals: enrolment, finance, academic performance, staff and governance reports.',
    isSystem: false,
  },
  {
    slug: 'accountant',
    name: 'Accountant',
    description:
      'Finance module: fee structures, invoices, payments, receipts, expenses and financial reports.',
    isSystem: false,
  },
  {
    slug: 'security',
    name: 'Security Officer',
    description:
      'Gate and safety module: staff attendance, drop-off/pick-up, visitors, incidents and emergencies.',
    isSystem: false,
  },
  {
    slug: 'teacher',
    name: 'Teacher',
    description:
      'Assigned classes and subjects, attendance, assignments, resources and result entry/submission.',
    isSystem: false,
  },
  {
    slug: 'head_of_department',
    name: 'Head of Department',
    description:
      'Teacher scope plus department oversight: attendance approval and first-stage exam moderation.',
    isSystem: false,
  },
  {
    slug: 'exam_officer',
    name: 'Exam Officer',
    description:
      'Examination administration: exam setup, result approval/publication and paper release.',
    isSystem: false,
  },
  {
    slug: 'head_of_security',
    name: 'Head of Security',
    description:
      'Safety process owner: gate operations oversight, incidents, emergencies and devices.',
    isSystem: false,
  },
  {
    slug: 'nurse',
    name: 'Nurse',
    description:
      'Medical records, consent and emergency response. No access to grades or finance.',
    isSystem: false,
  },
  {
    slug: 'librarian',
    name: 'Librarian',
    description: 'Library inventory and catalogue documents only.',
    isSystem: false,
  },
  {
    slug: 'transport_officer',
    name: 'Transport Officer',
    description:
      'Transport gate movements, vehicle documents and route notices.',
    isSystem: false,
  },
  {
    slug: 'receptionist',
    name: 'Receptionist',
    description:
      'Enquiries, visitor pre-registration, contact messages and helpdesk intake.',
    isSystem: false,
  },
  {
    slug: 'hr_officer',
    name: 'HR Officer',
    description:
      'Staff profiles, contracts, leave, appraisals and recruitment. No grades or finance execution.',
    isSystem: false,
  },
  {
    slug: 'counsellor',
    name: 'Counsellor',
    description:
      'Student welfare: attendance/behaviour visibility, counselling records and consent.',
    isSystem: false,
  },
  {
    slug: 'it_officer',
    name: 'IT Officer',
    description:
      'Technical account support, delivery health and system settings view.',
    isSystem: false,
  },
  {
    slug: 'student',
    name: 'Student',
    description:
      'Own profile, timetable, attendance, assignments, submissions and published results.',
    isSystem: false,
  },
  {
    slug: 'parent',
    name: 'Parent',
    description:
      'Own account and linked children: academics, attendance, results, fees and communications.',
    isSystem: false,
  },
]

// Super Admin implicitly holds every permission (handled in code); it is
// also granted all rows explicitly for transparent reporting.
const ALL: PermissionSlug[] = PERMISSION_SLUGS.slice()

// Admin: broad operations, but not role/permission administration,
// system-level audit access, or owner-only fee approval (§6.5).
const ADMIN_EXCLUDE: PermissionSlug[] = [
  'roles.manage',
  'audit_logs.view',
  'fees.approve',
  'budgets.approve',
]

// Teacher: classroom delivery and grading. No finance access.
const TEACHER_PERMISSIONS: PermissionSlug[] = [
  'dashboard.view',
  'students.view',
  'parents.view',
  'teachers.view',
  'academic_sessions.view',
  'terms.view',
  'classes.view',
  'sections.view',
  'subjects.view',
  'enrollments.view',
  'attendance.view',
  'attendance.mark',
  'attendance.update',
  'assignments.view',
  'assignments.create',
  'assignments.update',
  'assignments.delete',
  'lesson_notes.view',
  'lesson_notes.manage',
  'submissions.view',
  'submissions.grade',
  'resources.view',
  'resources.manage',
  'exams.view',
  'exam_results.view',
  'exam_results.enter',
  'exam_results.update',
  'exam_results.submit',
  'report_cards.view',
  'timetable.view',
  'announcements.view',
  'notifications.view',
  'messages.view',
  'messages.send',
  'events.view',
  'gallery.view',
  'documents.view',
  'inventory.view',
  'security.incidents.report',
  'security.emergency.respond',
  'staff.leave.request',
  'calendar.view',
  'helpdesk.view',
  'helpdesk.create',
  'campuses.view',
  'reports.view',
]

// Student: own learning view only.
const STUDENT_PERMISSIONS: PermissionSlug[] = [
  'dashboard.view',
  'assignments.view',
  'submissions.view',
  'submissions.create',
  'resources.view',
  'attendance.view',
  'timetable.view',
  'exam_results.view',
  'report_cards.view',
  'announcements.view',
  'notifications.view',
  'messages.view',
  'messages.send',
  'events.view',
  'gallery.view',
  // Phase 4 helpdesk: a student may open and read their own tickets.
  'helpdesk.view',
  'helpdesk.create',
]

// Parent: linked-children view plus fee visibility.
const PARENT_PERMISSIONS: PermissionSlug[] = [
  'dashboard.view',
  'students.view',
  'assignments.view',
  'attendance.view',
  'timetable.view',
  'exam_results.view',
  'report_cards.view',
  'fees.view',
  'invoices.view',
  'payments.view',
  'receipts.view',
  'announcements.view',
  'notifications.view',
  'messages.view',
  'messages.send',
  'events.view',
  'gallery.view',
  'security.pickup.request',
  // Phase 4 helpdesk: parents may complain/ask about their own children.
  'helpdesk.view',
  'helpdesk.create',
]

// Owner: read-only oversight across every domain plus approvals where
// the requirements assign the owner as final approver. Operational
// management (discounts, instalment edits, leave administration) is not
// an owner permission.
const OWNER_PERMISSIONS: PermissionSlug[] = [
  'dashboard.view',
  'students.view',
  'parents.view',
  'teachers.view',
  'staff.view',
  'academic_sessions.view',
  'terms.view',
  'classes.view',
  'sections.view',
  'subjects.view',
  'enrollments.view',
  'attendance.view',
  'exam_results.view',
  'report_cards.view',
  'fees.view',
  'fees.approve',
  'invoices.view',
  'payments.view',
  'payments.approve',
  'receipts.view',
  'finance.export',
  'admissions.view',
  'id_cards.view',
  'documents.view',
  'documents.approve',
  'documents.retention.manage',
  'security.view',
  'reports.view',
  'reports.export',
  'announcements.view',
  'notifications.view',
  'messages.view',
  'events.view',
  'gallery.view',
  'campuses.view',
  'departments.view',
  'calendar.view',
  'report_card_templates.view',
  'approvals.view',
  'approvals.decide',
  'budgets.view',
  'budgets.approve',
  'payroll.view',
  'payroll.approve',
  // Phase 5 finance oversight: the owner reads (but does not execute)
  // expense, reconciliation and ledger reporting.
  'expenses.view',
  'reconciliation.view',
  'staff.contracts.view',
  'staff.contracts.approve',
  'custody.view',
  'consent.view',
  'cms.view',
  'helpdesk.view',
]

// Accountant: finance only — no grades, medical or discipline records.
const ACCOUNTANT_PERMISSIONS: PermissionSlug[] = [
  'dashboard.view',
  'students.view',
  'parents.view',
  'fees.view',
  'fees.manage_structure',
  'fees.discounts.manage',
  'invoices.view',
  'invoices.create',
  'invoices.update',
  'invoices.instalments.manage',
  'payments.view',
  'payments.record',
  'payments.verify',
  'payments.refund',
  'receipts.view',
  'receipts.generate',
  'finance.export',
  'documents.view',
  'reports.view',
  'reports.export',
  'announcements.view',
  'notifications.view',
  'messages.view',
  'events.view',
  'gallery.view',
  'staff.leave.request',
  // Phase 27 finance operations (payroll prepared by the accountant,
  // approved by the owner/two-person rule).
  'payroll.view',
  'payroll.manage',
  'expenses.view',
  'expenses.manage',
  'vendors.manage',
  'budgets.view',
  'budgets.manage',
  'reconciliation.view',
  'reconciliation.manage',
  'campuses.view',
]

// Security: gate and safety only — no grades, fees, medical or private
// teacher-parent messages.
const SECURITY_PERMISSIONS: PermissionSlug[] = [
  'dashboard.view',
  'students.view',
  'teachers.view',
  'staff.view',
  'security.view',
  'security.gate.manage',
  'security.student_gate.manage',
  'security.pickup.manage',
  'security.visitors.manage',
  'security.incidents.report',
  'security.incidents.manage',
  'security.emergency.respond',
  'notifications.view',
  'messages.view',
  'staff.leave.request',
  'gate.devices.manage',
  'security.custody_alert.view',
  'campuses.view',
]

// Head of Department: teacher delivery plus department oversight and
// first-stage exam moderation.
const HOD_PERMISSIONS: PermissionSlug[] = [
  ...TEACHER_PERMISSIONS,
  'attendance.approve',
  'exam_results.approve',
  'exams.update',
  'departments.view',
  'campuses.view',
  'approvals.view',
  'approvals.decide',
]

// Exam Officer: exam administration and second-stage release.
const EXAM_OFFICER_PERMISSIONS: PermissionSlug[] = [
  'dashboard.view',
  'students.view',
  'teachers.view',
  'classes.view',
  'sections.view',
  'subjects.view',
  'timetable.view',
  'calendar.view',
  'exams.view',
  'exams.create',
  'exams.update',
  'exam_results.view',
  'exam_results.enter',
  'exam_results.update',
  'exam_results.approve',
  'exam_results.publish',
  'report_cards.view',
  'report_cards.generate',
  'documents.view',
  'documents.approve',
  'notifications.view',
  'messages.view',
  'announcements.view',
  'approvals.view',
  'approvals.decide',
]

// Head of Security: gate-safety process owner.
const HEAD_SECURITY_PERMISSIONS: PermissionSlug[] = [
  ...SECURITY_PERMISSIONS,
  'staff.view',
  'security.incidents.manage',
  'security.emergency.manage',
  'approvals.view',
  'approvals.decide',
]

const NURSE_PERMISSIONS: PermissionSlug[] = [
  'dashboard.view',
  'students.view',
  'documents.view',
  'documents.manage',
  'notifications.view',
  'messages.view',
  'messages.send',
  'security.emergency.respond',
  'consent.view',
  'consent.manage',
  'announcements.view',
]

const LIBRARIAN_PERMISSIONS: PermissionSlug[] = [
  'dashboard.view',
  'students.view',
  'inventory.view',
  'inventory.manage',
  'documents.view',
  'notifications.view',
  'announcements.view',
]

const TRANSPORT_PERMISSIONS: PermissionSlug[] = [
  'dashboard.view',
  'students.view',
  'security.student_gate.manage',
  'documents.view',
  'documents.manage',
  'notifications.view',
  'messages.view',
  'announcements.view',
]

const RECEPTIONIST_PERMISSIONS: PermissionSlug[] = [
  'dashboard.view',
  'students.view',
  'parents.view',
  'admissions.view',
  'admissions.create',
  'admissions.guardians.manage',
  'id_cards.view',
  'contact_messages.view',
  'security.visitors.manage',
  'helpdesk.view',
  'helpdesk.manage',
  'notifications.view',
  'messages.view',
  'messages.send',
  'announcements.view',
  'documents.view',
  'documents.manage',
]

const HR_PERMISSIONS: PermissionSlug[] = [
  'dashboard.view',
  'staff.view',
  'staff.create',
  'staff.update',
  'staff.leave.manage',
  'staff.contracts.view',
  'staff.contracts.manage',
  'staff.appraisals.view',
  'staff.appraisals.manage',
  'staff.recruitment.view',
  'staff.recruitment.manage',
  'staff.substitutes.manage',
  'teachers.view',
  'documents.view',
  'documents.manage',
  'reports.view',
  'notifications.view',
  'messages.view',
  'announcements.view',
  'approvals.view',
]

const COUNSELLOR_PERMISSIONS: PermissionSlug[] = [
  'dashboard.view',
  'students.view',
  'attendance.view',
  'documents.view',
  'documents.manage',
  'notifications.view',
  'messages.view',
  'messages.send',
  'security.emergency.respond',
  'consent.view',
  'reports.view',
  'announcements.view',
]

const IT_PERMISSIONS: PermissionSlug[] = [
  'dashboard.view',
  'users.view',
  'users.update',
  'roles.view',
  'school.settings.view',
  'audit_logs.view',
  'notifications.view',
  'announcements.view',
]

export const ROLE_PERMISSIONS: Record<RoleSeed['slug'], PermissionSlug[]> = {
  super_admin: ALL,
  admin: ALL.filter((slug) => !ADMIN_EXCLUDE.includes(slug)),
  owner: OWNER_PERMISSIONS,
  accountant: ACCOUNTANT_PERMISSIONS,
  security: SECURITY_PERMISSIONS,
  head_of_security: HEAD_SECURITY_PERMISSIONS,
  teacher: TEACHER_PERMISSIONS,
  head_of_department: HOD_PERMISSIONS,
  exam_officer: EXAM_OFFICER_PERMISSIONS,
  nurse: NURSE_PERMISSIONS,
  librarian: LIBRARIAN_PERMISSIONS,
  transport_officer: TRANSPORT_PERMISSIONS,
  receptionist: RECEPTIONIST_PERMISSIONS,
  hr_officer: HR_PERMISSIONS,
  counsellor: COUNSELLOR_PERMISSIONS,
  it_officer: IT_PERMISSIONS,
  student: STUDENT_PERMISSIONS,
  parent: PARENT_PERMISSIONS,
}
