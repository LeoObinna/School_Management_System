/**
 * Never-reused student identifier allocation (Phase 2).
 *
 * `student_id_sequences` is a durable campus/year counter. The upsert
 * increments it in one atomic statement and returns the value it just
 * consumed, so concurrent enquiries cannot receive the same number.
 * Values are never decremented or reset: an archived student's number is
 * never handed to a new pupil.
 */
import { eq, sql } from 'drizzle-orm'
import {
  DEFAULT_CAMPUS_ID,
  campuses,
  studentIdSequences,
} from '../../database/schema'
import { smsConflict } from '../utils/http-errors'
import { formatAdmissionNumber } from '../utils/enrolment-policy'
import type { SmsDb } from '../utils/pagination'

export interface AllocatedAdmissionNumber {
  number: string
  campusId: string
  year: number
  sequence: number
}

/** Resolves the owning campus, defaulting to the active main campus. */
export async function resolveCampusId(
  client: SmsDb,
  preferred?: string | null,
): Promise<string> {
  if (preferred) {
    const [campus] = await client
      .select({ id: campuses.id })
      .from(campuses)
      .where(eq(campuses.id, preferred))
      .limit(1)
    if (!campus) throw smsConflict('Campus not found.')
    return campus.id
  }
  const [active] = await client
    .select({ id: campuses.id })
    .from(campuses)
    .where(eq(campuses.isActive, true))
    .orderBy(campuses.createdAt)
    .limit(1)
  return active?.id ?? DEFAULT_CAMPUS_ID
}

/**
 * Allocates the next admission number for the campus and year. The
 * sequence row is created on first use and incremented atomically
 * afterwards.
 */
export async function allocateAdmissionNumber(
  client: SmsDb,
  campusId: string,
  year = new Date().getFullYear(),
): Promise<AllocatedAdmissionNumber> {
  const [campus] = await client
    .select({ code: campuses.code })
    .from(campuses)
    .where(eq(campuses.id, campusId))
    .limit(1)
  if (!campus) throw smsConflict('Campus not found for number allocation.')

  const now = new Date().toISOString()
  const [row] = await client
    .insert(studentIdSequences)
    .values({
      campusId,
      year,
      purpose: 'student',
      nextValue: 1,
      createdAt: now,
      updatedAt: now,
    })
    .onConflictDoUpdate({
      target: [
        studentIdSequences.campusId,
        studentIdSequences.year,
        studentIdSequences.purpose,
      ],
      set: {
        nextValue: sql`${studentIdSequences.nextValue} + 1`,
        updatedAt: now,
      },
    })
    .returning({ nextValue: studentIdSequences.nextValue })

  const sequence = Number(row?.nextValue ?? 1)
  return {
    number: formatAdmissionNumber(campus.code, year, sequence),
    campusId,
    year,
    sequence,
  }
}
