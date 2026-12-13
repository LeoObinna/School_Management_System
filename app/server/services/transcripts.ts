/**
 * Student transcript (requirements §3 / §6).
 *
 * Report cards summarise one term; a transcript is the multi-session
 * academic record. This service reads the authoritative exam scores and
 * groups them by session → term → subject, which is exactly what a
 * transcript needs and what a report card alone cannot show.
 */
import { and, asc, eq, isNull } from 'drizzle-orm'
import {
  academicSessions,
  classes,
  examScores,
  examSubjects,
  exams,
  students,
  subjects,
  terms,
} from '../../database/schema'
import type {
  StudentTranscript,
  TranscriptSubjectRow,
  TranscriptTermRow,
} from '../../shared/types'
import { smsNotFound } from '../utils/http-errors'
import type { SmsDb } from '../utils/pagination'
import { computeStudentPosition } from './exams'

async function db(): Promise<SmsDb> {
  return (await import('../utils/db')).db
}

/** Score columns are stored ×100; expose two decimals to the client. */
function toScore(value: number | null): number | null {
  if (value === null || value === undefined) return null
  return Math.round((value / 100) * 100) / 100
}

export async function getStudentTranscript(
  studentId: string,
): Promise<StudentTranscript> {
  const client = await db()
  const [student] = await client
    .select({
      id: students.id,
      admissionNumber: students.admissionNumber,
      firstName: students.firstName,
      lastName: students.lastName,
      currentClass: classes.name,
    })
    .from(students)
    .leftJoin(classes, eq(classes.id, students.currentClassId))
    .where(and(eq(students.id, studentId), isNull(students.deletedAt)))
    .limit(1)
  if (!student) throw smsNotFound('Student not found.')

  const rows = await client
    .select({
      sessionId: exams.sessionId,
      sessionName: academicSessions.name,
      termId: exams.termId,
      termName: terms.name,
      classId: exams.classId,
      className: classes.name,
      subjectId: subjects.id,
      subjectName: subjects.name,
      subjectCode: subjects.code,
      score: examScores.score,
      maxScore: examSubjects.maxScore,
      grade: examScores.grade,
    })
    .from(examScores)
    .innerJoin(examSubjects, eq(examSubjects.id, examScores.examSubjectId))
    .innerJoin(exams, eq(exams.id, examSubjects.examId))
    .innerJoin(subjects, eq(subjects.id, examSubjects.subjectId))
    .innerJoin(academicSessions, eq(academicSessions.id, exams.sessionId))
    .leftJoin(terms, eq(terms.id, exams.termId))
    .innerJoin(classes, eq(classes.id, exams.classId))
    .where(eq(examScores.studentId, studentId))
    .orderBy(
      asc(academicSessions.name),
      asc(terms.name),
      asc(classes.name),
      asc(subjects.name),
    )

  const groups = new Map<string, TranscriptTermRow>()
  const classIdByKey = new Map<string, string>()
  for (const row of rows) {
    const key = `${row.sessionId}:${row.termId ?? 'none'}:${row.className}`
    classIdByKey.set(key, row.classId)
    let group = groups.get(key)
    if (!group) {
      group = {
        termId: row.termId,
        termName: row.termName ?? '—',
        sessionId: row.sessionId,
        sessionName: row.sessionName,
        className: row.className,
        subjects: [],
        average: null,
        position: null,
      }
      groups.set(key, group)
    }
    const subjectRow: TranscriptSubjectRow = {
      subjectId: row.subjectId,
      subjectName: row.subjectName,
      subjectCode: row.subjectCode,
      score: toScore(row.score),
      maxScore: toScore(row.maxScore),
      grade: row.grade ?? null,
      remark: null,
    }
    group.subjects.push(subjectRow)
  }

  const termRows = [...groups.values()].map((group) => {
    const percentages = group.subjects
      .filter(
        (s): s is TranscriptSubjectRow & { score: number; maxScore: number } =>
          s.score !== null && s.maxScore !== null && s.maxScore > 0,
      )
      .map((s) => (s.score / s.maxScore) * 100)
    const average =
      percentages.length > 0
        ? Math.round(
            (percentages.reduce((a, b) => a + b, 0) / percentages.length) * 100,
          ) / 100
        : null
    return { ...group, average }
  })

  // Class position per term, derived with the gradebook policy (the same
  // competition ranking used by results and report cards).
  const termKeys = [...groups.keys()]
  const positions = await Promise.all(
    termKeys.map(async (key) => {
      const group = groups.get(key)!
      return computeStudentPosition(
        client,
        studentId,
        group.sessionId,
        group.termId,
        classIdByKey.get(key)!,
        null,
      )
    }),
  )
  termRows.forEach((row, index) => {
    row.position = positions[index]?.position ?? null
  })

  const averages = termRows
    .map((t) => t.average)
    .filter((v): v is number => v !== null)
  const cumulativeAverage =
    averages.length > 0
      ? Math.round(
          (averages.reduce((a, b) => a + b, 0) / averages.length) * 100,
        ) / 100
      : null

  return {
    student: {
      id: student.id,
      admissionNumber: student.admissionNumber,
      firstName: student.firstName,
      lastName: student.lastName,
      currentClassName: student.currentClass ?? null,
    },
    terms: termRows,
    cumulativeAverage,
    generatedAt: new Date().toISOString(),
  }
}
