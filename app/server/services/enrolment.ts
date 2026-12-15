/**
 * Atomic enrolment bundle, onboarding and ID cards (Phase 2).
 *
 * One D1 batch performs the whole conversion:
 *   student status/placement + guardians/parents + account invitations +
 *   enrollment + onboarding checklist + ID-card requests + lifecycle event.
 * Either every row lands or none does.
 *
 * Accounts are provisioned as single-use invitations (never passwords),
 * matching the Phase 1 identity rules. Student logins wait for Phase 4
 * because the student profile has no verified email yet.
 */
import { and, asc, desc, eq, inArray, isNull, sql } from 'drizzle-orm'
import {
  academicSessions,
  admissionApplications,
  admissionDocuments,
  admissionGuardians,
  idCards,
  parents,
  roles,
  sections,
  studentEnrollments,
  studentLifecycleEvents,
  studentOnboardingItems,
  studentParents,
  students,
  terms,
  userInvitationRoles,
  userInvitations,
  users,
} from '../../database/schema'
import { classes } from '../../database/schema'
import {
  isUniqueViolation,
  smsConflict,
  smsFieldError,
  smsNotFound,
} from '../utils/http-errors'
import { toJsonList, toJsonModel } from '../utils/serialize'
import {
  runBatch,
  type D1BatchItem,
  type SmsDb,
} from '../utils/pagination'
import {
  createInvitationToken,
  hashInvitationToken,
  invitationExpiryIso,
} from '../utils/auth/invitations'
import { buildDomainEvent } from '../utils/events'
import {
  ONBOARDING_TEMPLATE,
  admissionCardNumber,
} from '../utils/enrolment-policy'
import { allocateAdmissionNumber, resolveCampusId } from './student-identifiers'
import { buildGuardianSync } from './admission-guardians'
import type { ApplicationEnroll, OnboardingUpdate, IdCardUpdate } from '../../shared/schemas'
import type {
  AdmissionEnrollResult,
  AdmissionGuardian,
  AdmissionIdCard,
  AdmissionOnboardingItem,
  EnrolmentInvitation,
  Parent,
  Student,
  StudentEnrollmentDetail,
  StudentLifecycleEvent,
} from '../../shared/types'

async function db(): Promise<SmsDb> {
  return (await import('../utils/db')).db
}

export interface EnrolmentActor {
  userId: string
}

const ENROLLABLE_STATUSES = ['accepted', 'waitlisted', 'admitted'] as const

type ApplicationRow = typeof admissionApplications.$inferSelect

async function applicationOrThrow(
  client: SmsDb,
  id: string,
): Promise<ApplicationRow> {
  const [row] = await client
    .select()
    .from(admissionApplications)
    .where(eq(admissionApplications.id, id))
    .limit(1)
  if (!row) throw smsNotFound('Application not found.')
  return row
}

// ---------------------------------------------------------------------------
// Onboarding / ID cards / lifecycle reads
// ---------------------------------------------------------------------------

export async function listOnboarding(
  studentId: string,
): Promise<AdmissionOnboardingItem[]> {
  const client = await db()
  const rows = await client
    .select()
    .from(studentOnboardingItems)
    .where(eq(studentOnboardingItems.studentId, studentId))
    .orderBy(asc(studentOnboardingItems.createdAt))
  return toJsonList<AdmissionOnboardingItem>(rows)
}

export async function listIdCards(studentId: string): Promise<AdmissionIdCard[]> {
  const client = await db()
  const rows = await client
    .select()
    .from(idCards)
    .where(eq(idCards.studentId, studentId))
    .orderBy(asc(idCards.ownerType), asc(idCards.version))
  return toJsonList<AdmissionIdCard>(rows)
}

export async function listLifecycleEvents(
  studentId: string,
): Promise<StudentLifecycleEvent[]> {
  const client = await db()
  const rows = await client
    .select()
    .from(studentLifecycleEvents)
    .where(eq(studentLifecycleEvents.studentId, studentId))
    .orderBy(desc(studentLifecycleEvents.createdAt))
  return toJsonList<StudentLifecycleEvent>(rows)
}

/** Completes or waives one onboarding checklist item. */
export async function updateOnboardingItem(
  itemId: string,
  input: OnboardingUpdate,
  actor: EnrolmentActor,
): Promise<AdmissionOnboardingItem> {
  const client = await db()
  const [item] = await client
    .select()
    .from(studentOnboardingItems)
    .where(eq(studentOnboardingItems.id, itemId))
    .limit(1)
  if (!item) throw smsNotFound('Onboarding item not found.')

  const now = new Date().toISOString()
  const completed = input.status === 'completed' || input.status === 'waived'
  const [updated] = await client
    .update(studentOnboardingItems)
    .set({
      status: input.status,
      notes: input.notes === undefined ? item.notes : input.notes,
      evidenceDocumentId:
        input.evidenceDocumentId === undefined
          ? item.evidenceDocumentId
          : input.evidenceDocumentId,
      verifiedById: actor.userId,
      completedAt: completed ? now : null,
      updatedAt: now,
    })
    .where(eq(studentOnboardingItems.id, itemId))
    .returning()
  if (!updated) throw smsNotFound('Onboarding item not found.')
  return toJsonModel<AdmissionOnboardingItem>(updated)
}

const ID_CARD_TRANSITIONS: Record<string, string[]> = {
  requested: ['approved', 'revoked'],
  approved: ['printed', 'revoked'],
  printed: ['issued', 'revoked'],
  issued: ['revoked', 'expired'],
  revoked: [],
  expired: ['approved'],
}

export async function updateIdCard(
  cardId: string,
  input: IdCardUpdate,
): Promise<AdmissionIdCard> {
  const client = await db()
  const [card] = await client
    .select()
    .from(idCards)
    .where(eq(idCards.id, cardId))
    .limit(1)
  if (!card) throw smsNotFound('ID card not found.')
  if (!ID_CARD_TRANSITIONS[card.status]?.includes(input.status)) {
    throw smsConflict(
      `An ID card cannot move from "${card.status}" to "${input.status}".`,
    )
  }

  const now = new Date().toISOString()
  const [updated] = await client
    .update(idCards)
    .set({
      status: input.status,
      documentId:
        input.documentId === undefined ? card.documentId : input.documentId,
      expiresAt:
        input.expiresAt === undefined
          ? card.expiresAt
          : input.expiresAt
            ? new Date(input.expiresAt).toISOString()
            : null,
      issuedAt: input.status === 'issued' ? now : card.issuedAt,
      printedAt: input.status === 'printed' ? now : card.printedAt,
      updatedAt: now,
    })
    .where(eq(idCards.id, cardId))
    .returning()
  if (!updated) throw smsNotFound('ID card not found.')
  return toJsonModel<AdmissionIdCard>(updated)
}

// ---------------------------------------------------------------------------
// Enrolment bundle
// ---------------------------------------------------------------------------

async function assertReferences(
  client: SmsDb,
  input: ApplicationEnroll,
): Promise<void> {
  const [sessionRow] = await client
    .select({ id: academicSessions.id })
    .from(academicSessions)
    .where(eq(academicSessions.id, input.sessionId))
    .limit(1)
  if (!sessionRow) {
    throw smsFieldError('sessionId', 'Academic session not found.')
  }
  const [classRow] = await client
    .select({ id: classes.id })
    .from(classes)
    .where(eq(classes.id, input.classId))
    .limit(1)
  if (!classRow) throw smsFieldError('classId', 'Class not found.')
  if (input.sectionId) {
    const [section] = await client
      .select({ classId: sections.classId })
      .from(sections)
      .where(eq(sections.id, input.sectionId))
      .limit(1)
    if (!section) throw smsFieldError('sectionId', 'Section not found.')
    if (section.classId !== input.classId) {
      throw smsFieldError('sectionId', 'Section does not belong to the class.')
    }
  }
  if (input.termId) {
    const [term] = await client
      .select({ sessionId: terms.sessionId })
      .from(terms)
      .where(eq(terms.id, input.termId))
      .limit(1)
    if (!term) throw smsFieldError('termId', 'Term not found.')
    if (term.sessionId !== input.sessionId) {
      throw smsFieldError('termId', 'Term does not belong to the session.')
    }
  }
}

interface InvitationRequest {
  email: string
  role: 'parent' | 'student'
  targetStudentId?: string
}

interface PendingInvitation {
  email: string
  role: 'parent' | 'student'
  token: string
  expiresAt: string
}

/**
 * Prepares one-time account invitations (never passwords). The same
 * email can receive both parent and student roles in one invitation.
 */
async function buildInvitations(
  client: SmsDb,
  requests: InvitationRequest[],
  campusId: string,
  now: string,
  actor: EnrolmentActor,
): Promise<{ statements: D1BatchItem[]; invitations: PendingInvitation[] }> {
  const byEmail = new Map<
    string,
    { roles: Set<'parent' | 'student'>; targetStudentId: string | null }
  >()
  for (const request of requests) {
    const email = request.email.trim().toLowerCase()
    if (!email) continue
    const entry = byEmail.get(email) ?? {
      roles: new Set<'parent' | 'student'>(),
      targetStudentId: null,
    }
    entry.roles.add(request.role)
    if (request.role === 'student' && request.targetStudentId) {
      entry.targetStudentId = request.targetStudentId
    }
    byEmail.set(email, entry)
  }
  if (byEmail.size === 0) return { statements: [], invitations: [] }

  const roleRows = await client
    .select({ id: roles.id, slug: roles.slug })
    .from(roles)
    .where(inArray(roles.slug, ['parent', 'student']))
  const roleBySlug = new Map(roleRows.map((row) => [row.slug, row.id]))
  if (roleBySlug.size === 0) return { statements: [], invitations: [] }

  const emails = [...byEmail.keys()]
  const taken = await client
    .select({ email: users.email })
    .from(users)
    .where(inArray(users.email, emails))
  const takenEmails = new Set(taken.map((row) => row.email.toLowerCase()))

  const statements: D1BatchItem[] = []
  const invitations: PendingInvitation[] = []
  for (const [email, entry] of byEmail) {
    if (takenEmails.has(email)) continue
    const roleIds = [...entry.roles]
      .map((role) => roleBySlug.get(role))
      .filter((roleId): roleId is string => Boolean(roleId))
    if (roleIds.length === 0) continue

    const token = createInvitationToken()
    const tokenHash = await hashInvitationToken(token)
    const invitationId = crypto.randomUUID()
    const expiresAt = invitationExpiryIso()
    // A pending invitation for this address is superseded (partial unique
    // index on unccepted/unrevoked email).
    statements.push(
      client
        .update(userInvitations)
        .set({ revokedAt: now, updatedAt: now })
        .where(
          and(
            eq(userInvitations.email, email),
            isNull(userInvitations.acceptedAt),
            isNull(userInvitations.revokedAt),
          ),
        ),
    )
    statements.push(
      client.insert(userInvitations).values({
        id: invitationId,
        email,
        campusId,
        tokenHash,
        expiresAt,
        targetStudentId: entry.roles.has('student')
          ? entry.targetStudentId
          : null,
        createdById: actor.userId,
        createdAt: now,
        updatedAt: now,
      }),
    )
    for (const roleId of roleIds) {
      statements.push(
        client.insert(userInvitationRoles).values({
          invitationId,
          roleId,
          createdAt: now,
        }),
      )
    }
    invitations.push({
      email,
      role: entry.roles.has('parent') ? 'parent' : 'student',
      token,
      expiresAt,
    })
  }
  return { statements, invitations }
}

async function onboardingSeed(
  client: SmsDb,
  applicationId: string,
  studentId: string,
  now: string,
): Promise<D1BatchItem[]> {
  const docs = await client
    .select({ checkStatus: admissionDocuments.checkStatus })
    .from(admissionDocuments)
    .where(eq(admissionDocuments.applicationId, applicationId))
  const documentsVerified =
    docs.length > 0 && docs.every((doc) => doc.checkStatus === 'verified')

  const statements: D1BatchItem[] = []
  for (const item of ONBOARDING_TEMPLATE) {
    const completed = item.itemType === 'documents' && documentsVerified
    statements.push(
      client
        .insert(studentOnboardingItems)
        .values({
          studentId,
          applicationId,
          itemType: item.itemType,
          label: item.label,
          status: completed ? 'completed' : 'pending',
          completedAt: completed ? now : null,
        })
        .onConflictDoNothing(),
    )
  }
  return statements
}

export async function enrolApplication(
  id: string,
  input: ApplicationEnroll,
  actor: EnrolmentActor,
): Promise<AdmissionEnrollResult> {
  const client = await db()
  const app = await applicationOrThrow(client, id)
  if (!ENROLLABLE_STATUSES.includes(app.status as (typeof ENROLLABLE_STATUSES)[number])) {
    throw smsConflict(
      'Only accepted, waitlisted or admitted applications can be enrolled.',
    )
  }
  await assertReferences(client, input)

  if (input.admissionNumber) {
    const [duplicate] = await client
      .select({ id: students.id })
      .from(students)
      .where(eq(students.admissionNumber, input.admissionNumber))
      .limit(1)
    if (duplicate && duplicate.id !== app.admittedStudentId) {
      throw smsConflict('A student with this admission number already exists.')
    }
  }

  const campusId = await resolveCampusId(client, app.campusId)

  for (let attempt = 0; attempt < 5; attempt++) {
    try {
      const now = new Date().toISOString()
      const enrollmentId = crypto.randomUUID()
      const statements: D1BatchItem[] = []

      let studentId = app.admittedStudentId
      let admissionNumber: string
      if (studentId) {
        const [existing] = await client
          .select({ admissionNumber: students.admissionNumber })
          .from(students)
          .where(eq(students.id, studentId))
          .limit(1)
        if (!existing) throw smsNotFound('Admitted student not found.')
        admissionNumber = existing.admissionNumber
      } else {
        admissionNumber =
          input.admissionNumber ??
          (await allocateAdmissionNumber(client, campusId)).number
        studentId = crypto.randomUUID()
        statements.push(
          client.insert(students).values({
            id: studentId,
            campusId,
            admissionNumber,
            firstName: app.firstName,
            lastName: app.lastName,
            otherNames: app.otherNames,
            gender: app.gender,
            dateOfBirth: app.dateOfBirth,
            nationality: app.nationality,
            address: app.address,
            status: 'enrolled',
            currentClassId: input.classId,
            currentSectionId: input.sectionId ?? null,
            enrolledAt: input.enrollmentDate,
            admittedAt: now,
          }),
        )
      }

      statements.push(
        client
          .update(students)
          .set({
            campusId,
            status: 'enrolled',
            currentClassId: input.classId,
            currentSectionId: input.sectionId ?? null,
            enrolledAt: input.enrollmentDate,
            updatedAt: now,
          })
          .where(eq(students.id, studentId)),
      )

      const guardians = await buildGuardianSync(client, app, studentId, campusId)
      statements.push(...guardians.statements)

      const guardianEmails =
        input.provisionGuardianAccounts === false || guardians.links.length === 0
          ? []
          : (
              await client
                .select({ email: parents.email })
                .from(parents)
                .where(
                  inArray(
                    parents.id,
                    guardians.links.map((link) => link.parentId),
                  ),
                )
            )
              .map((row) => row.email)
              .filter((email): email is string => Boolean(email))
      const invitationRequests: InvitationRequest[] = guardianEmails.map(
        (email) => ({ email, role: 'parent' }),
      )
      const studentEmail = input.studentEmail?.trim().toLowerCase()
      if (input.provisionStudentAccount !== false && studentEmail) {
        invitationRequests.push({
          email: studentEmail,
          role: 'student',
          targetStudentId: studentId,
        })
      }
      const invitations = await buildInvitations(
        client,
        invitationRequests,
        campusId,
        now,
        actor,
      )
      statements.push(...invitations.statements)

      statements.push(
        client.insert(studentEnrollments).values({
          id: enrollmentId,
          studentId,
          campusId,
          sessionId: input.sessionId,
          termId: input.termId ?? null,
          classId: input.classId,
          sectionId: input.sectionId ?? null,
          rollNumber: input.rollNumber ?? null,
          enrollmentDate: input.enrollmentDate,
          status: 'active',
        }),
      )

      statements.push(...(await onboardingSeed(client, id, studentId, now)))

      const studentCardNumber = admissionCardNumber(admissionNumber, 'student')
      statements.push(
        client
          .insert(idCards)
          .values({
            cardNumber: studentCardNumber,
            ownerType: 'student',
            studentId,
            requestedById: actor.userId,
          })
          .onConflictDoNothing(),
      )
      guardians.links.forEach((link, index) => {
        statements.push(
          client
            .insert(idCards)
            .values({
              cardNumber: admissionCardNumber(
                admissionNumber,
                'guardian',
                1,
                index + 1,
              ),
              ownerType: 'guardian',
              studentId,
              parentId: link.parentId,
              requestedById: actor.userId,
            })
            .onConflictDoNothing(),
        )
      })

      statements.push(
        client.insert(studentLifecycleEvents).values({
          studentId,
          enrollmentId,
          fromStatus: app.admittedStudentId ? 'admitted' : 'applicant',
          toStatus: 'enrolled',
          reason: 'admission_enrolment',
          effectiveDate: input.enrollmentDate,
          requestedById: actor.userId,
          notes: `Enrolled from application ${app.applicationNumber}.`,
        }),
      )

      statements.push(
        client
          .update(admissionApplications)
          .set({
            status: 'enrolled',
            campusId,
            admittedStudentId: studentId,
            offerRespondedAt: app.offerRespondedAt ?? now,
            decidedAt: app.decidedAt ?? now,
            reviewedById: app.reviewedById ?? actor.userId,
            reviewedAt: app.reviewedAt ?? now,
            decidedById: app.decidedById ?? actor.userId,
            workflowVersion: sql`${admissionApplications.workflowVersion} + 1`,
            updatedAt: now,
          })
          .where(eq(admissionApplications.id, id)),
      )

      const event = buildDomainEvent(
        client,
        {
          eventType: 'student.enrolled',
          aggregateType: 'student',
          aggregateId: studentId,
          campusId,
          payload: {
            admissionNumber,
            applicationNumber: app.applicationNumber,
            sessionId: input.sessionId,
            classId: input.classId,
            enrollmentId,
          },
        },
        ['notifications.enrolment'],
      )
      statements.push(...event.statements)

      await runBatch(client, statements)
      return await loadEnrolmentResult(
        client,
        id,
        studentId,
        admissionNumber,
        invitations.invitations,
      )
    } catch (error) {
      if (isUniqueViolation(error) && attempt < 4) continue
      if (isUniqueViolation(error)) {
        throw smsConflict(
          'Enrolment conflict: the admission number or enrollment already exists.',
        )
      }
      throw error
    }
  }
  throw smsConflict('Could not allocate a unique admission number.')
}

async function loadEnrolmentResult(
  client: SmsDb,
  applicationId: string,
  studentId: string,
  admissionNumber: string,
  invitations: EnrolmentInvitation[],
): Promise<AdmissionEnrollResult> {
  const [student] = await client
    .select()
    .from(students)
    .where(eq(students.id, studentId))
    .limit(1)
  if (!student) throw smsNotFound('Student not found after enrolment.')

  const [enrollRow] = await client
    .select({
      id: studentEnrollments.id,
      studentId: studentEnrollments.studentId,
      sessionId: studentEnrollments.sessionId,
      termId: studentEnrollments.termId,
      classId: studentEnrollments.classId,
      sectionId: studentEnrollments.sectionId,
      rollNumber: studentEnrollments.rollNumber,
      enrollmentDate: studentEnrollments.enrollmentDate,
      status: studentEnrollments.status,
      notes: studentEnrollments.notes,
      createdAt: studentEnrollments.createdAt,
      updatedAt: studentEnrollments.updatedAt,
      studentName: sql<string>`trim(${students.firstName} || ' ' || ${students.lastName})`,
      className: classes.name,
      sectionName: sections.name,
      sessionName: academicSessions.name,
      termName: terms.name,
    })
    .from(studentEnrollments)
    .innerJoin(students, eq(studentEnrollments.studentId, students.id))
    .innerJoin(
      academicSessions,
      eq(studentEnrollments.sessionId, academicSessions.id),
    )
    .leftJoin(terms, eq(studentEnrollments.termId, terms.id))
    .innerJoin(classes, eq(studentEnrollments.classId, classes.id))
    .leftJoin(sections, eq(studentEnrollments.sectionId, sections.id))
    .where(
      and(
        eq(studentEnrollments.studentId, studentId),
        eq(studentEnrollments.status, 'active'),
      ),
    )
    .orderBy(desc(studentEnrollments.createdAt))
    .limit(1)

  const [primaryParent] = await client
    .select({ parent: parents })
    .from(studentParents)
    .innerJoin(parents, eq(studentParents.parentId, parents.id))
    .where(eq(studentParents.studentId, studentId))
    .orderBy(desc(studentParents.isPrimary), asc(studentParents.createdAt))
    .limit(1)

  const [guardians, onboarding, cards, application] = await Promise.all([
    listGuardianRows(client, applicationId),
    listOnboarding(studentId),
    listIdCards(studentId),
    loadApplicationDetail(client, applicationId),
  ])

  return {
    application,
    student: toJsonModel<Student>(student),
    enrollment: toJsonModel<StudentEnrollmentDetail>(enrollRow!),
    parent: primaryParent
      ? toJsonModel<Parent>(primaryParent.parent)
      : null,
    admissionNumber,
    guardians,
    onboarding,
    idCards: cards,
    invitations,
  }
}

async function listGuardianRows(
  client: SmsDb,
  applicationId: string,
): Promise<AdmissionGuardian[]> {
  const rows = await client
    .select()
    .from(admissionGuardians)
    .where(eq(admissionGuardians.applicationId, applicationId))
    .orderBy(desc(admissionGuardians.isPrimary))
  return toJsonList<AdmissionGuardian>(rows)
}

/** Re-uses the admissions detail projection to avoid a second shape. */
async function loadApplicationDetail(
  client: SmsDb,
  applicationId: string,
): Promise<AdmissionEnrollResult['application']> {
  const { loadApplicationDetail: load } = await import('./admissions')
  return load(client, applicationId)
}
