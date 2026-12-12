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
    | 'teacher'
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
]

// Owner: read-only oversight across every domain plus approvals where
// the requirements assign the owner as final approver.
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
  'fees.discounts.manage',
  'invoices.view',
  'invoices.instalments.manage',
  'payments.view',
  'payments.approve',
  'receipts.view',
  'finance.export',
  'admissions.view',
  'documents.view',
  'documents.approve',
  'security.view',
  'reports.view',
  'reports.export',
  'staff.leave.manage',
  'staff.leave.request',
  'announcements.view',
  'notifications.view',
  'messages.view',
  'events.view',
  'gallery.view',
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
]

export const ROLE_PERMISSIONS: Record<RoleSeed['slug'], PermissionSlug[]> = {
  super_admin: ALL,
  admin: ALL.filter((slug) => !ADMIN_EXCLUDE.includes(slug)),
  owner: OWNER_PERMISSIONS,
  accountant: ACCOUNTANT_PERMISSIONS,
  security: SECURITY_PERMISSIONS,
  teacher: TEACHER_PERMISSIONS,
  student: STUDENT_PERMISSIONS,
  parent: PARENT_PERMISSIONS,
}
