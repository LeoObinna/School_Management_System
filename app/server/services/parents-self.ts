/**
 * Parent self-service queries (README §17, Phase 9).
 *
 * Backs the /parents/me dashboard payload, /parents/me/children and the
 * /parents/me/children/:studentId/{results,attendance} routes. These
 * functions are deliberately scoped to the calling parent (resolved
 * server-side via resolveActorBusinessIds.children); they never accept
 * a parentId from the client. Child-specific routes accept a studentId
 * path param but the service re-verifies it is in the actor's children
 * list before returning any data.
 *
 * Reuses existing services where they already enforce parent scoping:
 *  - {@link listTimetableEntries} already branches on actor.scope and
 *    filters by children's enrolled class ids (not used directly here
 *    — the page links to the shared /timetable view which does this).
 *  - {@link getStudentResults} already enforces parent ownership via
 *    parentOwnsStudent and the publication lock.
 *  - {@link studentAttendance} already enforces parent ownership via
 *    assertStudentAccess.
 *
 * The fees summary is computed directly here from student_invoices for
 * the actor's children (issued/partially_paid statuses) to avoid
 * coupling the dashboard hub to the finance actor resolver.
 */
import { and, asc, desc, eq, inArray, isNull } from 'drizzle-orm'
import {
  academicSessions,
  announcements,
  classes,
  parents,
  reportCards,
  sections,
  studentInvoices,
  studentParents,
  studentEnrollments,
  students,
  subjects,
  teacherClassAssignments,
  teachers,
  terms,
  users,
} from '../../database/schema'
import { listAssignments } from './assignments'
import { getStudentResults } from './exams'
import { listTimetableEntries, studentAttendance } from './schedule'
import type { ActorProfile } from '../utils/auth/actor'
import { familyTargetFilter, familyTargetViewer } from '../utils/announcement-scope'
import { smsConflict, smsForbidden, smsNotFound } from '../utils/http-errors'
import { roleSlugsForUser } from '../utils/auth/account-guard'
import { hashPassword } from '../utils/auth/password'
import type { SmsDb } from '../utils/pagination'
import { toJsonModel } from '../utils/serialize'
import type {
  AnnouncementListItem,
  InvoiceStatus,
  ParentChildSummary,
  ParentChildOverview,
  ParentFeesSummary,
  ParentOverview,
  ParentSelf,
  ParentSelfProfile,
  ParentTeacherContact,
  StudentAttendanceSummary,
  StudentResultSummary,
} from '../../shared/types'
import type {
  AssignmentListQuery,
  MyChildResultsQuery,
  StudentAttendanceQuery,
  TimetableListQuery,
} from '../../shared/schemas'
import type { GuardianCapability } from '../../shared/types'
import { guardianCanAccessChild } from '../../shared/utils/guardian-scope'

async function db(): Promise<SmsDb> {
  return (await import('../utils/db')).db
}

const activeParent = isNull(parents.deletedAt)
const activeStudent = isNull(students.deletedAt)

const OUTSTANDING_INVOICE_STATUSES: InvoiceStatus[] = [
  'issued',
  'partially_paid',
]

/**
 * True when an invoice is past its due date and still carries a
 * balance. Mirrors finance.ts isInvoiceOverdue so the dashboard number
 * matches the invoices page.
 */
function isOverdue(
  dueDate: string | null,
  balance: number,
  status: InvoiceStatus,
): boolean {
  if (!dueDate || balance <= 0) return false
  if (status === 'draft' || status === 'void' || status === 'paid') {
    return false
  }
  const due = new Date(`${dueDate}T23:59:59`).getTime()
  return Number.isFinite(due) && due < Date.now()
}

/**
 * Asserts the requested studentId belongs to the calling parent. Returns
 * the validated studentId on success; throws 403 otherwise. This is the
 * self-service guard on top of the deeper ownership checks inside
 * getStudentResults / studentAttendance — it catches probing attempts
 * early with a consistent 403.
 */
function assertChildOf(actor: ActorProfile, studentId: string): void {
  if (actor.isStaff) return
  if (!actor.children.includes(studentId)) {
    throw smsForbidden('You can only view your own children.')
  }
}

/**
 * Parent-child guard for endpoints whose downstream service does not
 * re-verify ownership. `isStaff` is permission-derived, and parents now
 * hold `assignments.view`, so only a real admin may bypass the child
 * list here. Teachers and other staff use the school-wide endpoints.
 */
function assertChildOfStrict(actor: ActorProfile, studentId: string): void {
  if (actor.isAdmin) return
  if (!actor.children.includes(studentId)) {
    throw smsForbidden('You can only view your own children.')
  }
}

/**
 * Phase 4: per-guardian permission gate (spec §7.3). The link must exist
 * and be active (`children` already reflects that) AND grant the
 * capability — a second guardian may be allowed billing but not grades.
 * Admins bypass; every other caller, including a teacher who is also a
 * parent, is held to their own link.
 */
function assertGuardianCapability(
  actor: ActorProfile,
  studentId: string,
  capability: GuardianCapability,
): void {
  if (actor.isAdmin) return
  if (
    !guardianCanAccessChild(
      actor.guardianLinks,
      studentId,
      capability,
    )
  ) {
    throw smsForbidden(
      'Your guardian permissions for this child do not include that record.',
    )
  }
}

/** Child ids whose guardian link grants the capability. */
function permittedChildIds(
  actor: ActorProfile,
  capability: GuardianCapability,
): string[] {
  if (actor.isAdmin) return actor.children
  return actor.children.filter((id) =>
    guardianCanAccessChild(actor.guardianLinks, id, capability),
  )
}

// ---------------------------------------------------------------------------
// /parents/me — aggregated dashboard payload
// ---------------------------------------------------------------------------

/**
 * Resolves the calling parent's profile or 404s when the caller has no
 * linked parent record (admins/teachers/students hitting /parents/me
 * should see the empty state on the page, not a 500). Parents never see
 * another family's data — the parentId and child list are sourced from
 * the actor.
 */
export async function getParentSelf(actor: ActorProfile): Promise<ParentSelf> {
  if (actor.children.length === 0) {
    // Either no parent profile linked, or a parent with no children yet.
    // Distinguish: if there's no parent profile at all, 404 (empty state).
    const client = await db()
    const [parentRow] = await client
      .select({ id: parents.id })
      .from(parents)
      .where(and(eq(parents.userId, actor.userId), activeParent))
      .limit(1)
    if (!parentRow) {
      throw smsNotFound('No parent profile linked to this account.')
    }
  }
  const client = await db()

  // --- Profile row: parent contact details (read-only).
  const [profileRow] = await client
    .select({
      id: parents.id,
      firstName: parents.firstName,
      lastName: parents.lastName,
      otherNames: parents.otherNames,
      email: parents.email,
      phone: parents.phone,
      gender: parents.gender,
      occupation: parents.occupation,
      address: parents.address,
      photoUrl: parents.photoUrl,
    })
    .from(parents)
    .where(and(eq(parents.userId, actor.userId), activeParent))
    .limit(1)
  if (!profileRow) {
    throw smsNotFound('Parent profile not found.')
  }
  const profile: ParentSelfProfile = profileRow as ParentSelfProfile

  // --- Children with current placement (currentClass/currentSection
  // denormalised names + student_parents relationship).
  const childRows = await client
    .select({
      studentId: students.id,
      admissionNumber: students.admissionNumber,
      firstName: students.firstName,
      lastName: students.lastName,
      otherNames: students.otherNames,
      gender: students.gender,
      status: students.status,
      currentClassName: classes.name,
      currentSectionName: sections.name,
      relationship: studentParents.relationship,
      isPrimary: studentParents.isPrimary,
      portalManagedByParent: students.portalManagedByParent,
      childLogin: users.email,
    })
    .from(studentParents)
    .innerJoin(
      students,
      and(eq(studentParents.studentId, students.id), activeStudent),
    )
    .leftJoin(users, eq(students.userId, users.id))
    .leftJoin(classes, eq(students.currentClassId, classes.id))
    .leftJoin(sections, eq(students.currentSectionId, sections.id))
    .where(eq(studentParents.parentId, profile.id))
    .orderBy(desc(studentParents.isPrimary), students.lastName)
  const children: ParentChildSummary[] = childRows.map(toChildSummary)

  // --- 5 most recent published announcements for parents: those for
  // everyone and those addressed to parents. (Earlier every published
  // notice showed, including staff-only ones; security audit Dec 2026.)
  const familyViewer = await familyTargetViewer(client, actor)
  const announcementRows = await client
    .select({
      announcement: announcements,
      authorName: users.name,
    })
    .from(announcements)
    .leftJoin(users, eq(announcements.authorId, users.id))
    .where(
      and(
        eq(announcements.status, 'published'),
        inArray(announcements.audience, ['all', 'parents']),
        familyViewer ? familyTargetFilter(familyViewer) : undefined,
      ),
    )
    .orderBy(desc(announcements.createdAt))
    .limit(5)
  const recentAnnouncements = announcementRows.map((r) => ({
    ...toJsonModel<AnnouncementListItem>(r.announcement),
    authorName: r.authorName ?? null,
  }))

  // --- Outstanding fees summary across children with finance permission.
  const fees: ParentFeesSummary = await computeFeesSummary(
    client,
    permittedChildIds(actor, 'finance'),
  )

  return { profile, children, recentAnnouncements, fees }
}

async function computeFeesSummary(
  client: SmsDb,
  childIds: string[],
): Promise<ParentFeesSummary> {
  if (childIds.length === 0) {
    return { outstandingInvoiceCount: 0, outstandingBalance: 0, overdueInvoiceCount: 0 }
  }
  const rows = await client
    .select({
      balance: studentInvoices.balance,
      dueDate: studentInvoices.dueDate,
      status: studentInvoices.status,
    })
    .from(studentInvoices)
    .where(
      and(
        inArray(studentInvoices.studentId, childIds),
        inArray(studentInvoices.status, OUTSTANDING_INVOICE_STATUSES),
      ),
    )
  let outstandingBalance = 0
  let overdueInvoiceCount = 0
  for (const r of rows) {
    outstandingBalance += r.balance
    if (isOverdue(r.dueDate, r.balance, r.status)) {
      overdueInvoiceCount += 1
    }
  }
  return {
    outstandingInvoiceCount: rows.length,
    outstandingBalance,
    overdueInvoiceCount,
  }
}

// ---------------------------------------------------------------------------
// /parents/me/children — full child roster for the calling parent
// ---------------------------------------------------------------------------

/**
 * Returns the calling parent's children with current placement. This is
 * the same data as getParentSelf().children but exposed as a dedicated
 * endpoint so the page can refresh the roster without pulling the whole
 * dashboard payload.
 */
export async function listMyChildren(
  actor: ActorProfile,
): Promise<{ data: ParentChildSummary[] }> {
  if (actor.children.length === 0) {
    return { data: [] }
  }
  const client = await db()
  const rows = await client
    .select({
      studentId: students.id,
      admissionNumber: students.admissionNumber,
      firstName: students.firstName,
      lastName: students.lastName,
      otherNames: students.otherNames,
      gender: students.gender,
      status: students.status,
      currentClassName: classes.name,
      currentSectionName: sections.name,
      relationship: studentParents.relationship,
      isPrimary: studentParents.isPrimary,
      portalManagedByParent: students.portalManagedByParent,
      childLogin: users.email,
    })
    .from(studentParents)
    .innerJoin(
      students,
      and(eq(studentParents.studentId, students.id), activeStudent),
    )
    .leftJoin(users, eq(students.userId, users.id))
    .leftJoin(classes, eq(students.currentClassId, classes.id))
    .leftJoin(sections, eq(students.currentSectionId, sections.id))
    // Only this parent's own links: a child with two guardians was listed
    // twice, sometimes with the other guardian's relationship.
    .innerJoin(
      parents,
      and(eq(parents.id, studentParents.parentId), eq(parents.userId, actor.userId)),
    )
    .where(inArray(studentParents.studentId, actor.children))
    .orderBy(desc(studentParents.isPrimary), students.lastName)
  return { data: rows.map(toChildSummary) }
}

/**
 * The child's sign-in name is shown only for a login the parent manages
 * (crèche to Primary 3); older pupils' logins stay their own.
 */
function toChildSummary(
  row: Omit<ParentChildSummary, 'childLogin' | 'hasLogin'> & { childLogin: string | null },
): ParentChildSummary {
  return {
    ...row,
    hasLogin: row.childLogin !== null,
    childLogin: row.portalManagedByParent ? row.childLogin : null,
  }
}

/**
 * A parent sets a new password for a young child's login they manage
 * (crèche to Primary 3, `portalManagedByParent`). Allowed only for a
 * child linked to this parent whose login holds the pupil role alone,
 * so a wrongly linked staff account can never be reset this way. The
 * child is not asked to change it: the parent keeps it (workflow audit,
 * December 2026, finding 14). The caller revokes the child's sessions.
 */
export async function setManagedChildPassword(
  actor: ActorProfile,
  studentId: string,
  newPassword: string,
): Promise<{ childUserId: string }> {
  if (!actor.children.includes(studentId)) {
    throw smsNotFound('Child not found.')
  }
  const client = await db()
  const [child] = await client
    .select({
      userId: students.userId,
      portalManagedByParent: students.portalManagedByParent,
    })
    .from(students)
    .where(and(eq(students.id, studentId), activeStudent))
    .limit(1)
  if (!child) throw smsNotFound('Child not found.')
  if (!child.portalManagedByParent) {
    throw smsForbidden(
      "This child manages their own login. Ask the school office to reset it.",
    )
  }
  if (!child.userId) {
    throw smsConflict('This child has no login yet. Ask the school office to create one.')
  }
  const childRoles = await roleSlugsForUser(child.userId)
  if (childRoles.length !== 1 || childRoles[0] !== 'student') {
    throw smsForbidden('Ask the school office to reset this login.')
  }
  const passwordHash = await hashPassword(newPassword)
  const now = new Date().toISOString()
  await client
    .update(users)
    .set({
      password: passwordHash,
      mustChangePassword: false,
      passwordChangedAt: now,
      // A child locked out by wrong guesses can sign in again.
      failedLoginAttempts: 0,
      lockedUntil: null,
      updatedAt: now,
    })
    .where(and(eq(users.id, child.userId), eq(users.isActive, true)))
  return { childUserId: child.userId }
}

// ---------------------------------------------------------------------------
// /parents/me/children/:studentId/results — published results for one child
// ---------------------------------------------------------------------------

/**
 * Returns one child's result summary for one session+term. Reuses
 * {@link getStudentResults} which already enforces parent ownership
 * (parentOwnsStudent) and the publication lock. We additionally assert
 * the studentId is in the actor's children so a probing parent gets a
 * 403 instead of relying on the deeper check.
 */
export async function getChildResults(
  studentId: string,
  query: MyChildResultsQuery,
  actor: ActorProfile,
) {
  assertChildOf(actor, studentId)
  assertGuardianCapability(actor, studentId, 'academic')
  return getStudentResults(
    studentId,
    query.sessionId,
    query.termId,
    actor,
  )
}

// ---------------------------------------------------------------------------
// /parents/me/children/:studentId/attendance — attendance for one child
// ---------------------------------------------------------------------------

/**
 * Returns one child's attendance summary + daily records. Reuses
 * {@link studentAttendance} which already enforces parent ownership via
 * assertStudentAccess. We additionally assert the studentId is in the
 * actor's children for an early, consistent 403 on probe attempts.
 */
export async function getChildAttendance(
  studentId: string,
  query: StudentAttendanceQuery,
  actor: ActorProfile,
) {
  assertChildOf(actor, studentId)
  assertGuardianCapability(actor, studentId, 'academic')
  return studentAttendance(studentId, query, actor)
}

// ---------------------------------------------------------------------------
// /parents/me/children/:studentId/assignments — published work for one child
// ---------------------------------------------------------------------------

/**
 * Returns one child's published assignments plus that child's submission
 * state. Reuses {@link listAssignments}' student branch by pinning the
 * actor's studentId, so drafts and other families never leak. `teacherId`
 * is cleared so a teacher-parent is not re-scoped to work they authored.
 */
export async function getChildAssignments(
  studentId: string,
  query: AssignmentListQuery,
  actor: ActorProfile,
) {
  assertChildOfStrict(actor, studentId)
  assertGuardianCapability(actor, studentId, 'academic')
  return listAssignments(query, {
    ...actor,
    // Pin family scoping: a parent holds assignments.view, which would
    // otherwise mark them as staff and return the whole school.
    isStaff: actor.isAdmin,
    isAdmin: actor.isAdmin,
    teacherId: null,
    studentId,
    children: [studentId],
  })
}

// ---------------------------------------------------------------------------
// /parents/me/children/:studentId/timetable — weekly schedule for one child
// ---------------------------------------------------------------------------

/**
 * Returns one child's timetable. Reuses {@link listTimetableEntries}, which
 * already narrows parents to their children's enrolled classes; the actor's
 * child list is pinned to the verified student so siblings never mix.
 */
export async function getChildTimetable(
  studentId: string,
  query: TimetableListQuery,
  actor: ActorProfile,
) {
  assertChildOfStrict(actor, studentId)
  assertGuardianCapability(actor, studentId, 'academic')
  return listTimetableEntries(query, {
    ...actor,
    isStaff: actor.isAdmin,
    isAdmin: actor.isAdmin,
    teacherId: null,
    studentId,
    children: [studentId],
  })
}

// ---------------------------------------------------------------------------
// /parents/me/teachers — deduped teacher contacts (Phase 16B)
// ---------------------------------------------------------------------------

/**
 * The teachers of the calling parent's children, deduped across class
 * and subject assignments for the children's active-enrollment
 * sessions. Powers the message composer: `userId` is the teacher's
 * linked login account (the message recipient); teachers without a
 * user account are listed but can't receive messages. A parent of no
 * children gets an empty list. The child scope comes from the actor —
 * never the client — so a parent can only ever see teachers of their
 * own children's classes.
 */
export async function listMyTeachers(
  actor: ActorProfile,
): Promise<{ data: ParentTeacherContact[] }> {
  // Only children whose link grants academic visibility expose teachers.
  const childIds = permittedChildIds(actor, 'academic')
  if (childIds.length === 0) {
    return { data: [] }
  }
  const client = await db()

  // Children's active enrollments define the class+session scope.
  const enrollRows = await client
    .select({
      sessionId: studentEnrollments.sessionId,
      classId: studentEnrollments.classId,
    })
    .from(studentEnrollments)
    .where(
      and(
        inArray(studentEnrollments.studentId, childIds),
        eq(studentEnrollments.status, 'active'),
      ),
    )
  const sessionIds = [...new Set(enrollRows.map((r) => r.sessionId))]
  const classIds = [...new Set(enrollRows.map((r) => r.classId))]
  if (sessionIds.length === 0 || classIds.length === 0) {
    return { data: [] }
  }

  const rows = await client
    .select({
      teacherId: teachers.id,
      userId: teachers.userId,
      firstName: teachers.firstName,
      lastName: teachers.lastName,
      isPrimaryTeacher: teacherClassAssignments.isPrimaryTeacher,
      className: classes.name,
      subjectName: subjects.name,
    })
    .from(teacherClassAssignments)
    .innerJoin(
      teachers,
      and(
        eq(teacherClassAssignments.teacherId, teachers.id),
        eq(teachers.isActive, true),
        isNull(teachers.deletedAt),
      ),
    )
    .innerJoin(classes, eq(teacherClassAssignments.classId, classes.id))
    .innerJoin(subjects, eq(teacherClassAssignments.subjectId, subjects.id))
    .where(
      and(
        inArray(teacherClassAssignments.classId, classIds),
        inArray(teacherClassAssignments.sessionId, sessionIds),
      ),
    )
    .orderBy(
      desc(teacherClassAssignments.isPrimaryTeacher),
      asc(classes.name),
      asc(subjects.name),
      asc(teachers.lastName),
    )

  // Dedupe (teacherId, classId, subjectId) — the same teacher can hold
  // overlapping rows across a child's enrollments.
  const seen = new Set<string>()
  const data: ParentTeacherContact[] = []
  for (const r of rows) {
    const key = `${r.teacherId}:${r.className}:${r.subjectName}`
    if (seen.has(key)) continue
    seen.add(key)
    data.push({
      teacherId: r.teacherId,
      userId: r.userId,
      name: `${r.firstName} ${r.lastName}`.trim(),
      className: r.className,
      subjectName: r.subjectName,
      isPrimaryTeacher: r.isPrimaryTeacher,
    })
  }
  return { data }
}

// ---------------------------------------------------------------------------
// /parents/me/overview — per-child portal snapshot (Phase 16B)
// ---------------------------------------------------------------------------

function emptyAttendanceSummary(): StudentAttendanceSummary {
  return {
    total: 0,
    present: 0,
    absent: 0,
    late: 0,
    excused: 0,
    attendanceRate: null,
  }
}

function computeChildFees(
  rows: Array<{ balance: number; dueDate: string | null; status: InvoiceStatus }>,
): ParentFeesSummary {
  let outstandingBalance = 0
  let overdueInvoiceCount = 0
  for (const r of rows) {
    outstandingBalance += r.balance
    if (isOverdue(r.dueDate, r.balance, r.status)) {
      overdueInvoiceCount += 1
    }
  }
  return {
    outstandingInvoiceCount: rows.length,
    outstandingBalance,
    overdueInvoiceCount,
  }
}

/**
 * Per-child dashboard snapshot: current-term progress (via
 * {@link getStudentResults} — the publication lock applies, so
 * unpublished terms show null), cumulative average across published
 * report cards, current-term attendance summary and per-child
 * outstanding fees. Children are resolved from the actor; a probing
 * parent can never widen the list. A child failing one sub-query
 * (e.g. not actively enrolled this session) yields null/empty for that
 * slice instead of failing the whole overview.
 */
export async function getParentOverview(
  actor: ActorProfile,
): Promise<ParentOverview> {
  if (actor.children.length === 0) {
    return { session: null, term: null, children: [] }
  }
  const client = await db()

  const [session] = await client
    .select({ id: academicSessions.id, name: academicSessions.name })
    .from(academicSessions)
    .where(eq(academicSessions.isCurrent, true))
    .limit(1)
  const [term] = await client
    .select({ id: terms.id, name: terms.name })
    .from(terms)
    .where(eq(terms.isCurrent, true))
    .limit(1)

  const children: ParentChildOverview[] = []
  for (const childId of actor.children) {
    const [child] = await client
      .select({
        id: students.id,
        admissionNumber: students.admissionNumber,
        firstName: students.firstName,
        lastName: students.lastName,
        className: classes.name,
      })
      .from(students)
      .leftJoin(classes, eq(students.currentClassId, classes.id))
      .where(and(eq(students.id, childId), activeStudent))
      .limit(1)
    if (!child) continue

    // Phase 4: each slice is gated by this guardian's link for the child.
    const canAcademic =
      actor.isAdmin ||
      guardianCanAccessChild(actor.guardianLinks, childId, 'academic')
    const canFinance =
      actor.isAdmin ||
      guardianCanAccessChild(actor.guardianLinks, childId, 'finance')

    // --- Current-term progress (published results only).
    let progress: StudentResultSummary | null = null
    if (canAcademic && session && term) {
      try {
        progress = await getStudentResults(childId, session.id, term.id, actor)
      } catch {
        // Not actively enrolled this session — no progress slice.
        progress = null
      }
    }

    // --- Cumulative average across published report cards (×100 ints).
    let cumulativeAverage: string | null = null
    if (canAcademic) {
      const rcRows = await client
        .select({ averageScore: reportCards.averageScore })
        .from(reportCards)
        .where(
          and(
            eq(reportCards.studentId, childId),
            eq(reportCards.status, 'published'),
            isNull(reportCards.archivedAt),
          ),
        )
      const rcSum = rcRows.reduce((acc, r) => acc + (r.averageScore ?? 0), 0)
      cumulativeAverage =
        rcRows.length > 0 ? (rcSum / rcRows.length / 100).toFixed(2) : null
    }

    // --- Attendance for the current session/term.
    let attendance = emptyAttendanceSummary()
    if (canAcademic && session) {
      try {
        const query = {
          sessionId: session.id,
          ...(term ? { termId: term.id } : {}),
        }
        attendance = (await studentAttendance(childId, query, actor)).summary
      } catch {
        attendance = emptyAttendanceSummary()
      }
    }

    // --- Per-child outstanding fees.
    const invoiceRows = canFinance
      ? await client
          .select({
            balance: studentInvoices.balance,
            dueDate: studentInvoices.dueDate,
            status: studentInvoices.status,
          })
          .from(studentInvoices)
          .where(
            and(
              eq(studentInvoices.studentId, childId),
              inArray(studentInvoices.status, OUTSTANDING_INVOICE_STATUSES),
            ),
          )
      : []

    children.push({
      studentId: child.id,
      name: `${child.firstName} ${child.lastName}`.trim(),
      admissionNumber: child.admissionNumber,
      className: child.className,
      progress,
      cumulativeAverage,
      attendance,
      fees: computeChildFees(invoiceRows),
    })
  }

  return {
    session: session ?? null,
    term: term ?? null,
    children,
  }
}
