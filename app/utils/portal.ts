/**
 * Portal routing helpers (Phase 16A).
 *
 * Shared by the login redirect (pages/auth/login.vue) and the global
 * route guard (middleware/auth.global.ts). Per the Phase 16 owner
 * decision: student/parent/teacher accounts land on their /portal/*
 * home; staff/admin land on the staff dashboard at /dashboard (Phase
 * 18A routing move — the public site owns `/`). Among portal roles the
 * mapping prefers teacher > parent > student so a user with several
 * linked profiles lands on the most operational portal. This is
 * UX-only routing — the server's RBAC/row-level checks remain
 * authoritative for every page and endpoint.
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

const STAFF_ROLES: RoleSlug[] = ['super_admin', 'admin']

/**
 * The caller's primary portal role, or null when the roles are
 * staff/admin (no portal redirect) or none of the portal roles.
 */
export function primaryPortalRole(roles: RoleSlug[]): PortalRole | null {
  if (roles.some((role) => STAFF_ROLES.includes(role))) {
    return null
  }
  for (const role of PORTAL_ROLE_ORDER) {
    if (roles.includes(role)) return role
  }
  return null
}

/** Post-login landing path ('/dashboard' for staff/unknown). */
export function landingPathForRoles(roles: RoleSlug[]): string {
  if (roles.includes('super_admin') || roles.includes('admin')) {
    return '/dashboard'
  }
  // Dedicated staff roles land on the surface they own.
  if (roles.includes('security')) return '/security'
  if (roles.includes('accountant')) return '/finance/invoices'
  const role = primaryPortalRole(roles)
  return role ? PORTAL_HOMES[role] : '/dashboard'
}
