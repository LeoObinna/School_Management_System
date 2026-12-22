/**
 * Staff navigation data (shared by the role-aware shell).
 *
 * Every item carries the permission slug that gates it; the shell filters
 * on `auth.can(...)` so an inaccessible module is never advertised. The
 * server stays authoritative for every page and endpoint.
 */
export interface StaffNavItem {
  to: string
  label: string
  permission: string
}

/** Compact primary nav shown in the header. */
export const STAFF_PRIMARY_NAV: StaffNavItem[] = [
  { to: '/dashboard', label: 'Dashboard', permission: 'dashboard.view' },
  { to: '/students', label: 'Students', permission: 'students.view' },
  { to: '/academics/sessions', label: 'Academics', permission: 'academic_sessions.view' },
  { to: '/attendance', label: 'Attendance', permission: 'attendance.view' },
  { to: '/finance/invoices', label: 'Finance', permission: 'invoices.view' },
  { to: '/reports', label: 'Reports', permission: 'reports.view' },
]

/** Every staff module, grouped for the expandable menu. */
export const STAFF_NAV_GROUPS: Array<{ label: string; items: StaffNavItem[] }> = [
  {
    label: 'People',
    items: [
      { to: '/students', label: 'Students', permission: 'students.view' },
      { to: '/parents', label: 'Parents & guardians', permission: 'parents.view' },
      { to: '/families', label: 'Families', permission: 'families.view' },
      { to: '/teachers', label: 'Teachers', permission: 'teachers.view' },
      { to: '/staff', label: 'Staff', permission: 'staff.view' },
      { to: '/staff/contracts', label: 'HR contracts', permission: 'staff.contracts.view' },
      { to: '/staff/substitutions', label: 'Substitutions', permission: 'staff.substitutes.manage' },
      { to: '/users', label: 'Login accounts', permission: 'users.view' },
      { to: '/roles', label: 'Roles & permissions', permission: 'roles.view' },
      { to: '/enrollments', label: 'Enrollments', permission: 'enrollments.view' },
      { to: '/enrollments/promote', label: 'Promotion', permission: 'enrollments.update' },
    ],
  },
  {
    label: 'Academics',
    items: [
      { to: '/academics/sessions', label: 'Sessions & terms', permission: 'academic_sessions.view' },
      { to: '/academics/classes', label: 'Classes', permission: 'classes.view' },
      { to: '/academics/subjects', label: 'Subjects', permission: 'subjects.view' },
      { to: '/academics/assignments', label: 'Teaching assignments', permission: 'teacher_assignments.manage' },
      { to: '/timetable', label: 'Timetable', permission: 'timetable.view' },
      { to: '/exams', label: 'Exams', permission: 'exams.view' },
      { to: '/assignments', label: 'Assignments', permission: 'assignments.view' },
      { to: '/resources', label: 'Resources', permission: 'resources.view' },
    ],
  },
  {
    label: 'Teaching',
    items: [
      { to: '/exam-results/enter', label: 'Enter results', permission: 'exam_results.enter' },
      { to: '/submissions/to-grade', label: 'Submissions to grade', permission: 'submissions.view' },
      { to: '/my-classes', label: 'My classes', permission: 'teachers.view' },
      { to: '/my-students', label: 'My students', permission: 'students.view' },
      { to: '/my-results', label: 'My results', permission: 'exam_results.view' },
    ],
  },
  {
    label: 'Attendance & reports',
    items: [
      { to: '/attendance', label: 'Attendance', permission: 'attendance.view' },
      { to: '/reports', label: 'Reports', permission: 'reports.view' },
      { to: '/approvals', label: 'Approvals', permission: 'approvals.view' },
      { to: '/reports/owner', label: 'Owner dashboard', permission: 'reports.view' },
    ],
  },
  {
    label: 'Finance',
    items: [
      { to: '/finance/invoices', label: 'Invoices & payments', permission: 'invoices.view' },
      { to: '/finance/payments', label: 'Payment tracking', permission: 'payments.view' },
      { to: '/finance/fees', label: 'Fee structures', permission: 'fees.view' },
      { to: '/finance/discounts', label: 'Discounts & scholarships', permission: 'fees.discounts.manage' },
      { to: '/finance/expenses', label: 'Expenses & vendors', permission: 'expenses.view' },
      { to: '/finance/budgets', label: 'Budgets', permission: 'budgets.view' },
      { to: '/finance/reconciliation', label: 'Bank reconciliation', permission: 'reconciliation.view' },
      { to: '/finance/ageing', label: 'Debtors ageing', permission: 'finance.export' },
      { to: '/payroll', label: 'Payroll', permission: 'payroll.view' },
    ],
  },
  {
    label: 'Admissions',
    items: [
      { to: '/manage/admissions', label: 'Applications', permission: 'admissions.view' },
      { to: '/manage/contact-messages', label: 'Contact messages', permission: 'contact_messages.view' },
      { to: '/manage/helpdesk', label: 'Helpdesk', permission: 'helpdesk.manage' },
    ],
  },
  {
    label: 'Communication',
    items: [
      { to: '/manage/announcements', label: 'Announcements', permission: 'announcements.view' },
      { to: '/messages', label: 'Messages', permission: 'messages.view' },
      { to: '/notifications', label: 'Notifications', permission: 'notifications.view' },
      { to: '/manage/events', label: 'Events', permission: 'events.view' },
      { to: '/manage/gallery', label: 'Gallery', permission: 'gallery.view' },
      { to: '/manage/pages', label: 'Website pages', permission: 'cms.view' },
    ],
  },
  {
    label: 'Safety & security',
    items: [
      { to: '/security', label: 'Security & safety', permission: 'security.view' },
      { to: '/security/report', label: 'Report incident', permission: 'security.incidents.report' },
      { to: '/security/devices', label: 'Gate devices', permission: 'gate.devices.manage' },
      { to: '/staff/leave', label: 'Staff leave', permission: 'staff.leave.request' },
    ],
  },
  {
    label: 'Operations',
    items: [
      { to: '/documents', label: 'Documents', permission: 'documents.view' },
      { to: '/inventory', label: 'Inventory', permission: 'inventory.view' },
      { to: '/audit-logs', label: 'Audit logs', permission: 'audit_logs.view' },
    ],
  },
  {
    label: 'System',
    items: [
      { to: '/settings', label: 'School settings', permission: 'school.settings.view' },
      { to: '/account', label: 'My account', permission: '' },
    ],
  },
]
