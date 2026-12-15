/**
 * Staff substitution service (Student safety & operations).
 *
 * Records who covers an absent teacher or staff member on a given date.
 * A substitute cannot be double-booked on the same date, and status
 * moves planned → confirmed → completed (cancellation allowed before
 * completion).
 */
import { and, desc, eq, inArray, or, sql, type SQL } from 'drizzle-orm'
import { alias } from 'drizzle-orm/sqlite-core'
import {
  classes,
  staffProfiles,
  staffSubstitutions,
  teachers,
  users,
} from '../../database/schema'
import type {
  SubstitutionCreate,
  SubstitutionListQuery,
  SubstitutionUpdate,
} from '../../shared/schemas'
import type {
  Paginated,
  StaffSubstitutionItem,
  SubstitutionStatus,
} from '../../shared/types'
import type { ActorProfile } from '../utils/auth/actor'
import {
  smsConflict,
  smsFieldError,
  smsNotFound,
} from '../utils/http-errors'
import type { SmsDb } from '../utils/pagination'
import { toJsonModel } from '../utils/serialize'

async function db(): Promise<SmsDb> {
  return (await import('../utils/db')).db
}

export const SUBSTITUTION_TRANSITIONS: Record<
  SubstitutionStatus,
  SubstitutionStatus[]
> = {
  planned: ['confirmed', 'cancelled'],
  confirmed: ['completed', 'cancelled'],
  completed: [],
  cancelled: [],
}

export function canTransitionSubstitution(
  from: SubstitutionStatus,
  to: SubstitutionStatus,
): boolean {
  return SUBSTITUTION_TRANSITIONS[from].includes(to)
}

function substitutionSelect(client: SmsDb) {
  const absentTeacher = alias(teachers, 'absent_teacher')
  const substituteTeacher = alias(teachers, 'substitute_teacher')
  const creator = alias(users, 'substitution_creator')
  return client
    .select({
      substitution: staffSubstitutions,
      absentFirst: absentTeacher.firstName,
      absentLast: absentTeacher.lastName,
      staffFirst: staffProfiles.firstName,
      staffLast: staffProfiles.lastName,
      substituteFirst: substituteTeacher.firstName,
      substituteLast: substituteTeacher.lastName,
      className: classes.name,
      creatorName: creator.name,
    })
    .from(staffSubstitutions)
    .leftJoin(absentTeacher, eq(staffSubstitutions.teacherId, absentTeacher.id))
    .leftJoin(
      staffProfiles,
      eq(staffSubstitutions.staffProfileId, staffProfiles.id),
    )
    .leftJoin(
      substituteTeacher,
      eq(staffSubstitutions.substituteTeacherId, substituteTeacher.id),
    )
    .leftJoin(classes, eq(staffSubstitutions.classId, classes.id))
    .leftJoin(creator, eq(staffSubstitutions.createdById, creator.id))
}

type SubstitutionRow = {
  substitution: typeof staffSubstitutions.$inferSelect
  absentFirst: string | null
  absentLast: string | null
  staffFirst: string | null
  staffLast: string | null
  substituteFirst: string | null
  substituteLast: string | null
  className: string | null
  creatorName: string | null
}

function mapSubstitution(row: SubstitutionRow): StaffSubstitutionItem {
  const isTeacher = row.substitution.personType === 'teacher'
  const absentFirst = isTeacher ? row.absentFirst : row.staffFirst
  const absentLast = isTeacher ? row.absentLast : row.staffLast
  return toJsonModel<StaffSubstitutionItem>({
    ...row.substitution,
    reason: row.substitution.reason ?? null,
    notes: row.substitution.notes ?? null,
    absentPersonName:
      [absentFirst, absentLast].filter(Boolean).join(' ') || 'Unknown',
    substituteName:
      [row.substituteFirst, row.substituteLast].filter(Boolean).join(' ') ||
      'Unknown',
    className: row.className ?? null,
    createdByName: row.creatorName ?? null,
  })
}

async function reload(id: string): Promise<StaffSubstitutionItem> {
  const client = await db()
  const [row] = await substitutionSelect(client)
    .where(eq(staffSubstitutions.id, id))
    .limit(1)
  if (!row) throw smsNotFound('Substitution not found.')
  return mapSubstitution(row)
}

export async function listSubstitutions(
  query: SubstitutionListQuery,
): Promise<Paginated<StaffSubstitutionItem>> {
  const client = await db()
  const filters: Array<SQL | undefined> = [
    query.date ? eq(staffSubstitutions.date, query.date) : undefined,
    query.status ? eq(staffSubstitutions.status, query.status) : undefined,
    query.substituteTeacherId
      ? eq(staffSubstitutions.substituteTeacherId, query.substituteTeacherId)
      : undefined,
  ]
  const filter = and(...filters)
  const totalRows = await client
    .select({ n: sql<number>`cast(count(*) as integer)` })
    .from(staffSubstitutions)
    .where(filter)
  const total = Number(totalRows[0]?.n) || 0
  const rows = await substitutionSelect(client)
    .where(filter)
    .orderBy(desc(staffSubstitutions.date), desc(staffSubstitutions.createdAt))
    .limit(query.perPage)
    .offset((query.page - 1) * query.perPage)
  return {
    data: rows.map(mapSubstitution),
    meta: {
      currentPage: query.page,
      perPage: query.perPage,
      total,
      lastPage: Math.max(1, Math.ceil(total / query.perPage)),
    },
  }
}

export async function createSubstitution(
  input: SubstitutionCreate,
  actor: ActorProfile,
): Promise<StaffSubstitutionItem> {
  const client = await db()

  if (input.personType === 'teacher') {
    const [row] = await client
      .select({ id: teachers.id })
      .from(teachers)
      .where(eq(teachers.id, input.teacherId!))
      .limit(1)
    if (!row) throw smsFieldError('teacherId', 'Teacher not found.')
  } else {
    const [row] = await client
      .select({ id: staffProfiles.id })
      .from(staffProfiles)
      .where(eq(staffProfiles.id, input.staffProfileId!))
      .limit(1)
    if (!row) throw smsFieldError('staffProfileId', 'Staff member not found.')
  }

  const [substitute] = await client
    .select({ id: teachers.id })
    .from(teachers)
    .where(eq(teachers.id, input.substituteTeacherId))
    .limit(1)
  if (!substitute) {
    throw smsFieldError('substituteTeacherId', 'Substitute teacher not found.')
  }

  const [clash] = await client
    .select({ id: staffSubstitutions.id })
    .from(staffSubstitutions)
    .where(
      and(
        eq(staffSubstitutions.substituteTeacherId, input.substituteTeacherId),
        eq(staffSubstitutions.date, input.date),
        inArray(staffSubstitutions.status, ['planned', 'confirmed']),
      ),
    )
    .limit(1)
  if (clash) {
    throw smsConflict('This teacher is already covering another class on that date.')
  }

  const [created] = await client
    .insert(staffSubstitutions)
    .values({
      personType: input.personType,
      teacherId: input.personType === 'teacher' ? input.teacherId! : null,
      staffProfileId:
        input.personType === 'staff' ? input.staffProfileId! : null,
      substituteTeacherId: input.substituteTeacherId,
      date: input.date,
      classId: input.classId ?? null,
      reason: input.reason ?? null,
      status: 'planned',
      notes: input.notes ?? null,
      createdById: actor.userId,
    })
    .returning({ id: staffSubstitutions.id })
  if (!created) throw smsFieldError('form', 'Substitution could not be saved.')
  return reload(created.id)
}

export async function updateSubstitution(
  id: string,
  input: SubstitutionUpdate,
): Promise<StaffSubstitutionItem> {
  const client = await db()
  const [existing] = await client
    .select()
    .from(staffSubstitutions)
    .where(eq(staffSubstitutions.id, id))
    .limit(1)
  if (!existing) throw smsNotFound('Substitution not found.')

  if (input.status && input.status !== existing.status) {
    if (!canTransitionSubstitution(existing.status, input.status)) {
      throw smsConflict(
        `A ${existing.status} substitution cannot become ${input.status}.`,
      )
    }
  }

  await client
    .update(staffSubstitutions)
    .set({
      status: input.status ?? existing.status,
      notes: input.notes === undefined ? existing.notes : input.notes,
      updatedAt: new Date().toISOString(),
    })
    .where(eq(staffSubstitutions.id, id))
  return reload(id)
}

/** Active substitutions for a date, used by the daily digest. */
export async function substitutionsForDate(date: string) {
  const client = await db()
  return client
    .select({
      id: staffSubstitutions.id,
      status: staffSubstitutions.status,
      classId: staffSubstitutions.classId,
    })
    .from(staffSubstitutions)
    .where(
      and(
        eq(staffSubstitutions.date, date),
        or(
          eq(staffSubstitutions.status, 'planned'),
          eq(staffSubstitutions.status, 'confirmed'),
        ),
      ),
    )
}
