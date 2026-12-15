/**
 * Portal routing helpers (Phase 16A, extended for all 18 seeded roles).
 *
 * Shared by the login redirect (pages/auth/login.vue) and the global
 * route guard (middleware/auth.global.ts). Student/parent/teacher
 * accounts land on their /portal/* home; every specialist staff role
 * lands on the surface it owns; administrative roles land on the staff
 * dashboard. This is UX-only routing — the server's RBAC/row-level
 * checks remain authoritative for every page and endpoint.
 */
import type { RoleSlug } from '~/shared/types'

export const PORTAL_ROLE_ORDER = ['teacher', 'parent', 'student'] as const

export type PortalRole = (typeof PORTAL_ROLE_ORDER)[number]

export const PORTAL_HOMES: Record<PortalRole, string> = {
  teacher: '/portal/teacher',
  parent: '/portal/parent',
  student: '/portal/student',
}

/** Human label for the portal shell header. */
export const PORTAL_ROLE_LABELS: Record<PortalRole, string> = {
  teacher: 'Teacher portal',
  parent: 'Parent portal',
  student: 'Student portal',
}

/** All seeded role labels, used by the login role selector. */
export const ROLE_LABELS: Record<RoleSlug, string> = {
  super_admin: 'Super Admin',
  admin: 'Admin',
  owner: 'Owner / Proprietor',
  accountant: 'Accountant',
  security: 'Security Officer',
  head_of_security: 'Head of Security',
  teacher: 'Teacher',
  head_of_department: 'Head of Department',
  exam_officer: 'Exam Officer',
  nurse: 'Nurse',
  librarian: 'Librarian',
  transport_officer: 'Transport Officer',
  receptionist: 'Receptionist',
  hr_officer: 'HR Officer',
  counsellor: 'Counsellor',
  it_officer: 'IT Officer',
  student: 'Student',
  parent: 'Parent',
}

/**
 * Where each role lands after sign-in. Specialist roles map to the
 * module they own; roles whose module is not yet surfaced land on the
 * staff dashboard rather than a dead page.
 */
export const ROLE_LANDING: Record<RoleSlug, string> = {
  super_admin: '/dashboard',
  admin: '/dashboard',
  owner: '/reports/owner',
  accountant: '/finance/invoices',
  security: '/security',
  head_of_security: '/security',
  teacher: '/portal/teacher',
  head_of_department: '/approvals',
  exam_officer: '/exams',
  nurse: '/dashboard',
  librarian: '/resources',
  transport_officer: '/dashboard',
  receptionist: '/admissions',
  hr_officer: '/staff/contracts',
  counsellor: '/students',
  it_officer: '/settings',
  student: '/portal/student',
  parent: '/portal/parent',
}

/**
 * Landing precedence for accounts that hold several roles. Leadership
 * and operational ownership win over portal access so a teacher who is
 * also a parent keeps the staff workspace.
 */
export const ROLE_PRIORITY: RoleSlug[] = [
  'super_admin',
  'admin',
  'owner',
  'head_of_security',
  'security',
  'accountant',
  'hr_officer',
  'receptionist',
  'exam_officer',
  'head_of_department',
  'it_officer',
  'counsellor',
  'transport_officer',
  'librarian',
  'nurse',
  'teacher',
  'parent',
  'student',
]

/** Roles offered inside the login "Staff / Admin" choice. */
export const STAFF_ROLE_ORDER: RoleSlug[] = [
  'super_admin',
  'admin',
  'owner',
  'accountant',
  'security',
  'head_of_security',
  'head_of_department',
  'exam_officer',
  'hr_officer',
  'receptionist',
  'nurse',
  'librarian',
  'transport_officer',
  'counsellor',
  'it_officer',
]

const PORTAL_ROLE_SET = new Set<RoleSlug>([...PORTAL_ROLE_ORDER])

/** Portal-scoped navigation (only surfaces the role may use). */
export const PORTAL_NAV: Record<
  PortalRole,
  Array<{ to: string; label: string }>
> = {
  student: [
    { to: '/portal/student', label: 'Dashboard' },
    { to: '/portal/student/profile', label: 'Profile' },
    { to: '/portal/student/resources', label: 'Resources' },
    { to: '/portal/student/enrollment', label: 'Enrollment' },
    { to: '/portal/helpdesk', label: 'Helpdesk' },
  ],
  parent: [
    { to: '/portal/parent', label: 'Dashboard' },
    { to: '/portal/parent/children', label: 'Children' },
    { to: '/portal/parent/schedule', label: 'Schedule' },
    { to: '/portal/parent/assignments', label: 'Assignments' },
    { to: '/portal/parent/attendance', label: 'Attendance' },
    { to: '/portal/parent/fees', label: 'Fees' },
    { to: '/portal/parent/report-cards', label: 'Report cards' },
    { to: '/portal/parent/events', label: 'Events' },
    { to: '/portal/parent/announcements', label: 'Announcements' },
    { to: '/portal/parent/notifications', label: 'Notifications' },
    { to: '/portal/parent/messages', label: 'Messages' },
    { to: '/portal/parent/pickup', label: 'Pick-up' },
    { to: '/portal/helpdesk', label: 'Helpdesk' },
  ],
  teacher: [
    { to: '/portal/teacher', label: 'Dashboard' },
    { to: '/portal/teacher/attendance', label: 'Attendance' },
    { to: '/portal/teacher/scores', label: 'Scores' },
    { to: '/portal/teacher/lesson-notes', label: 'Notes' },
    { to: '/portal/teacher/performance', label: 'Performance' },
    { to: '/portal/helpdesk', label: 'Helpdesk' },
  ],
}

/** The landing page for one role. */
export function landingPathForRole(role: RoleSlug): string {
  return ROLE_LANDING[role] ?? '/dashboard'
}

/**
 * The caller's primary portal role, or null when the account holds any
 * staff role (including a specialist role combined with teacher).
 */
export function primaryPortalRole(roles: RoleSlug[]): PortalRole | null {
  if (roles.some((role) => !PORTAL_ROLE_SET.has(role))) {
    return null
  }
  for (const role of PORTAL_ROLE_ORDER) {
    if (roles.includes(role)) return role
  }
  return null
}

/** Post-login landing path for a multi-role account. */
export function landingPathForRoles(roles: RoleSlug[]): string {
  for (const role of ROLE_PRIORITY) {
    if (roles.includes(role)) return landingPathForRole(role)
  }
  return '/dashboard'
}
