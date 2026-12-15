/**
 * Year-end student promotion (Student lifecycle).
 *
 * One run moves a cohort from a source session to a target session:
 *  - promote: close the source enrollment and open an active enrollment
 *    in the next class (or the explicitly supplied class);
 *  - repeat: close the source enrollment and reopen the same class;
 *  - graduate / transfer: reuse the student-exit workflow so the record,
 *    enrollment and linked account are handled consistently;
 *  - skip: leave the student untouched.
 *
 * All validation happens before any write, and the promote/repeat writes
 * are batched in chunks under the D1 statement limit.
 */
import { and, asc, eq, inArray } from 'drizzle-orm'
import {
  academicSessions,
  classes,
  sections,
  studentEnrollments,
  studentLifecycleEvents,
  students,
} from '../../database/schema'
import type { PromotionRun } from '../../shared/schemas'
import type { ActorProfile } from '../utils/auth/actor'
import {
  smsConflict,
  smsFieldError,
  smsNotFound,
} from '../utils/http-errors'
import { runBatch, type D1BatchItem, type SmsDb } from '../utils/pagination'
import { recordStudentExit } from './people'

async function db(): Promise<SmsDb> {
  return (await import('../utils/db')).db
}

const BATCH_STATEMENT_LIMIT = 80

export interface PromotionRunResult {
  promoted: number
  repeated: number
  graduated: number
  transferred: number
  skipped: number
}

interface ClassRow {
  id: string
  name: string
  sequence: number
  campusId: string | null
}

/** Pure next-class lookup by sequence within the same campus. */
export function nextClassForClass(
  classList: ClassRow[],
  currentClassId: string,
): ClassRow | null {
  const current = classList.find((row) => row.id === currentClassId)
  if (!current) return null
  return (
    classList
      .filter(
        (row) =>
          row.sequence > current.sequence &&
          (!current.campusId || row.campusId === current.campusId),
      )
      .sort((a, b) => a.sequence - b.sequence)[0] ?? null
  )
}

function exitReason(outcome: 'graduate' | 'transfer'): 'graduation' | 'transfer_out' {
  return outcome === 'graduate' ? 'graduation' : 'transfer_out'
}

export async function promoteStudents(
  input: PromotionRun,
  actor: ActorProfile,
): Promise<PromotionRunResult> {
  const client = await db()

  const sessionRows = await client
    .select({ id: academicSessions.id, name: academicSessions.name })
    .from(academicSessions)
    .where(
      inArray(academicSessions.id, [input.fromSessionId, input.toSessionId]),
    )
  if (!sessionRows.some((row) => row.id === input.fromSessionId)) {
    throw smsFieldError('fromSessionId', 'Source session not found.')
  }
  if (!sessionRows.some((row) => row.id === input.toSessionId)) {
    throw smsFieldError('toSessionId', 'Target session not found.')
  }

  const studentIds = input.students.map((row) => row.studentId)
  const enrollmentRows = await client
    .select({
      enrollment: studentEnrollments,
      student: students,
    })
    .from(studentEnrollments)
    .innerJoin(students, eq(studentEnrollments.studentId, students.id))
    .where(
      and(
        inArray(studentEnrollments.studentId, studentIds),
        eq(studentEnrollments.sessionId, input.fromSessionId),
        eq(studentEnrollments.status, 'active'),
      ),
    )

  const byStudent = new Map(enrollmentRows.map((row) => [row.student.id, row]))
  for (const item of input.students) {
    if (!byStudent.has(item.studentId)) {
      throw smsFieldError(
        'students',
        'Every selected student needs an active enrollment in the source session.',
      )
    }
  }

  const classRows = await client
    .select({
      id: classes.id,
      name: classes.name,
      sequence: classes.sequence,
      campusId: classes.campusId,
    })
    .from(classes)
    .where(eq(classes.isActive, true))
    .orderBy(asc(classes.sequence))
  const classById = new Map(classRows.map((row) => [row.id, row]))

  const sectionRows = await client
    .select({
      id: sections.id,
      classId: sections.classId,
      name: sections.name,
      slug: sections.slug,
    })
    .from(sections)
    .where(eq(sections.isActive, true))
  const sectionById = new Map(sectionRows.map((row) => [row.id, row]))

  const now = new Date().toISOString()
  const statements: D1BatchItem[] = []
  const exits: Array<{
    studentId: string
    outcome: 'graduate' | 'transfer'
    notes: string | null
  }> = []
  let promoted = 0
  let repeated = 0
  let skipped = 0

  for (const item of input.students) {
    if (item.outcome === 'skip') {
      skipped += 1
      continue
    }
    if (item.outcome === 'graduate' || item.outcome === 'transfer') {
      exits.push({
        studentId: item.studentId,
        outcome: item.outcome,
        notes: item.notes ?? null,
      })
      continue
    }

    const current = byStudent.get(item.studentId)!
    const currentEnrollment = current.enrollment
    const currentClass = classById.get(currentEnrollment.classId)
    if (!currentClass) {
      throw smsFieldError(
        'students',
        `The current class for ${current.student.firstName} ${current.student.lastName} is unavailable.`,
      )
    }

    const targetClass =
      (item.outcome === 'promote'
        ? item.toClassId
          ? classById.get(item.toClassId)
          : nextClassForClass(classRows, currentEnrollment.classId)
        : item.toClassId
          ? classById.get(item.toClassId)
          : currentClass) ?? null
    if (!targetClass) {
      throw smsConflict(
        `No next class is configured for ${currentClass.name}; supply an explicit target class or add the next level.`,
      )
    }

    let targetSectionId: string | null = null
    if (item.toSectionId) {
      const section = sectionById.get(item.toSectionId)
      if (!section || section.classId !== targetClass.id) {
        throw smsFieldError(
          'students',
          'The target section does not belong to the target class.',
        )
      }
      targetSectionId = section.id
    } else if (currentEnrollment.sectionId) {
      const currentSection = sectionById.get(currentEnrollment.sectionId)
      if (currentSection) {
        const match = sectionRows.find(
          (row) =>
            row.classId === targetClass.id &&
            (row.slug === currentSection.slug ||
              row.name === currentSection.name),
        )
        targetSectionId = match?.id ?? null
      }
    }

    const newEnrollmentId = crypto.randomUUID()
    const status = item.outcome === 'promote' ? 'promoted' : 'repeated'
    const reason = item.outcome === 'promote' ? 'promotion' : 'repetition'

    statements.push(
      client
        .update(studentEnrollments)
        .set({ status, updatedAt: now })
        .where(eq(studentEnrollments.id, currentEnrollment.id)),
      client.insert(studentEnrollments).values({
        id: newEnrollmentId,
        studentId: item.studentId,
        sessionId: input.toSessionId,
        termId: null,
        classId: targetClass.id,
        sectionId: targetSectionId,
        rollNumber: null,
        enrollmentDate: input.effectiveDate,
        status: 'active',
        notes: item.notes ?? `${reason === 'promotion' ? 'Promoted' : 'Repeated'} from ${currentClass.name}`,
      }),
      client
        .update(students)
        .set({
          currentClassId: targetClass.id,
          currentSectionId: targetSectionId,
          status: 'active',
          updatedAt: now,
        })
        .where(eq(students.id, item.studentId)),
      client.insert(studentLifecycleEvents).values({
        studentId: item.studentId,
        enrollmentId: newEnrollmentId,
        fromStatus: 'active',
        toStatus: 'active',
        reason,
        effectiveDate: input.effectiveDate,
        requestedById: actor.userId,
        notes: item.notes ?? null,
      }),
    )

    if (item.outcome === 'promote') promoted += 1
    else repeated += 1
  }

  for (let i = 0; i < statements.length; i += BATCH_STATEMENT_LIMIT) {
    await runBatch(client, statements.slice(i, i + BATCH_STATEMENT_LIMIT))
  }

  for (const exit of exits) {
    await recordStudentExit(exit.studentId, {
      reason: exitReason(exit.outcome),
      exitDate: input.effectiveDate,
      notes: exit.notes ?? undefined,
    })
  }

  return {
    promoted,
    repeated,
    graduated: exits.filter((row) => row.outcome === 'graduate').length,
    transferred: exits.filter((row) => row.outcome === 'transfer').length,
    skipped,
  }
}

/** Read the source-session cohort for the promotion screen. */
export async function promotionCandidates(sessionId: string) {
  const client = await db()
  const [session] = await client
    .select({ id: academicSessions.id, name: academicSessions.name })
    .from(academicSessions)
    .where(eq(academicSessions.id, sessionId))
    .limit(1)
  if (!session) throw smsNotFound('Academic session not found.')

  const rows = await client
    .select({
      studentId: students.id,
      admissionNumber: students.admissionNumber,
      firstName: students.firstName,
      lastName: students.lastName,
      status: students.status,
      classId: classes.id,
      className: classes.name,
      sectionName: sections.name,
      enrollmentId: studentEnrollments.id,
    })
    .from(studentEnrollments)
    .innerJoin(students, eq(studentEnrollments.studentId, students.id))
    .leftJoin(classes, eq(studentEnrollments.classId, classes.id))
    .leftJoin(sections, eq(studentEnrollments.sectionId, sections.id))
    .where(
      and(
        eq(studentEnrollments.sessionId, sessionId),
        eq(studentEnrollments.status, 'active'),
        eq(students.status, 'active'),
      ),
    )
    .orderBy(asc(classes.sequence), asc(students.lastName))

  return { session, students: rows }
}
