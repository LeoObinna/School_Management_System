/**
 * Families (Phase 2).
 *
 * A family groups siblings and their guardians into one household so the
 * school can send one combined bill and keep one contact preference. A
 * pupil or guardian belongs to at most one family; moving them is an
 * explicit remove-then-add so nobody is silently re-homed.
 */
import {
  and,
  asc,
  count,
  desc,
  eq,
  inArray,
  isNull,
  like,
  or,
  sql,
  type SQL,
} from 'drizzle-orm'
import {
  classes,
  families,
  parents,
  studentParents,
  students,
} from '../../database/schema'
import type {
  FamilyCreate,
  FamilyListQuery,
  FamilyMemberBody,
  FamilyUpdate,
} from '../../shared/schemas'
import type {
  Family,
  FamilyDetail,
  FamilyListItem,
  FamilyParentMember,
  FamilyStudentMember,
  Paginated,
} from '../../shared/types'
import {
  isUniqueViolation,
  smsConflict,
  smsFieldError,
  smsNotFound,
} from '../utils/http-errors'
import { runBatch, type D1BatchItem, type SmsDb } from '../utils/pagination'
import { toJsonList, toJsonModel } from '../utils/serialize'
import {
  FAMILY_MIN_PUPILS,
  REGISTERED_PUPIL_STATUSES,
} from '../../shared/utils/family-policy'

async function db(): Promise<SmsDb> {
  return (await import('../utils/db')).db
}

const activeFamily = isNull(families.deletedAt)

function likePattern(search: string): string {
  return `%${search.replace(/[\\%_]/g, '\\$&')}%`
}

/** Pure: next family number after the highest existing one (FAM-0001…). */
export function nextFamilyNumber(highest: string | null | undefined): string {
  const match = highest?.match(/^FAM-(\d+)$/)
  const next = match ? Number(match[1]) + 1 : 1
  return `FAM-${String(next).padStart(4, '0')}`
}

/** Pure: column values for the create/update form fields. */
export function familyColumns(
  input: Partial<FamilyCreate>,
  now: string,
): Partial<typeof families.$inferInsert> {
  const { feePolicyAccepted, ...rest } = input
  const values: Partial<typeof families.$inferInsert> = { ...rest }
  if (feePolicyAccepted !== undefined) {
    values.feePolicyAcceptedAt = feePolicyAccepted ? now : null
  }
  return values
}

async function familyOrThrow(client: SmsDb, id: string) {
  const [row] = await client
    .select()
    .from(families)
    .where(and(eq(families.id, id), activeFamily))
    .limit(1)
  if (!row) {
    throw smsNotFound('Family not found.')
  }
  return row
}

async function assertBillingParent(
  client: SmsDb,
  familyId: string | null,
  billingParentId: string | null | undefined,
): Promise<void> {
  if (!billingParentId) return
  const [row] = await client
    .select({ familyId: parents.familyId })
    .from(parents)
    .where(and(eq(parents.id, billingParentId), isNull(parents.deletedAt)))
    .limit(1)
  if (!row || row.familyId !== familyId) {
    throw smsFieldError(
      'billingParentId',
      'The bill recipient must be a guardian in this family.',
    )
  }
}

export async function listFamilies(
  query: FamilyListQuery,
): Promise<Paginated<FamilyListItem>> {
  const client = await db()
  const where: SQL[] = [activeFamily]
  if (query.search) {
    const pattern = likePattern(query.search)
    const expr = or(
      like(families.name, pattern),
      like(families.familyNumber, pattern),
    )
    if (expr) where.push(expr)
  }
  // The outer family id, written with its table: in a single-table select
  // Drizzle drops the table from column names, so families.id inside
  // these subqueries would read the pupil's or guardian's own id (this
  // kept the pupil and guardian counts at 0).
  const familyIdRef = sql.raw('"families"."id"')
  // Registered pupils in the household: two or more make it a family.
  const statusList = sql.join(
    REGISTERED_PUPIL_STATUSES.map((st) => sql`${st}`),
    sql`, `,
  )
  const registeredCount = sql<number>`(
    SELECT COUNT(*) FROM ${students}
    WHERE ${students.familyId} = ${familyIdRef}
      AND ${students.deletedAt} IS NULL
      AND ${students.status} IN (${statusList})
  )`
  if (query.households !== 'all') {
    where.push(sql`${registeredCount} >= ${FAMILY_MIN_PUPILS}`)
  }
  const page = query.page ?? 1
  const perPage = query.perPage ?? 20
  const condition = and(...where)
  const [totalRow] = await client
    .select({ total: count() })
    .from(families)
    .where(condition)
  const rows = await client
    .select({
      family: families,
      studentCount: sql<number>`(
        SELECT COUNT(*) FROM ${students}
        WHERE ${students.familyId} = ${familyIdRef} AND ${students.deletedAt} IS NULL
      )`,
      parentCount: sql<number>`(
        SELECT COUNT(*) FROM ${parents}
        WHERE ${parents.familyId} = ${familyIdRef} AND ${parents.deletedAt} IS NULL
      )`,
      registeredCount,
    })
    .from(families)
    .where(condition)
    .orderBy(asc(families.name))
    .limit(perPage)
    .offset((page - 1) * perPage)
  const total = totalRow?.total ?? 0
  return {
    data: toJsonList<FamilyListItem>(
      rows.map((row) => ({
        ...row.family,
        studentCount: Number(row.studentCount),
        parentCount: Number(row.parentCount),
        isFamily: Number(row.registeredCount) >= FAMILY_MIN_PUPILS,
      })),
    ),
    meta: {
      currentPage: page,
      perPage,
      total,
      lastPage: Math.max(1, Math.ceil(total / perPage)),
    },
  } as Paginated<FamilyListItem>
}

export async function getFamilyDetail(id: string): Promise<FamilyDetail> {
  const client = await db()
  const family = await familyOrThrow(client, id)
  const studentRows = await client
    .select({
      id: students.id,
      admissionNumber: students.admissionNumber,
      firstName: students.firstName,
      lastName: students.lastName,
      status: students.status,
      currentClassId: students.currentClassId,
      className: classes.name,
    })
    .from(students)
    .leftJoin(classes, eq(students.currentClassId, classes.id))
    .where(and(eq(students.familyId, id), isNull(students.deletedAt)))
    .orderBy(asc(students.firstName))
  const parentRows = await client
    .select({
      id: parents.id,
      firstName: parents.firstName,
      lastName: parents.lastName,
      title: parents.title,
      phone: parents.phone,
      whatsappPhone: parents.whatsappPhone,
      email: parents.email,
      userId: parents.userId,
      staffProfileId: parents.staffProfileId,
    })
    .from(parents)
    .where(and(eq(parents.familyId, id), isNull(parents.deletedAt)))
    .orderBy(asc(parents.firstName))
  return {
    ...toJsonModel<Family>(family),
    students: toJsonList<FamilyStudentMember>(studentRows),
    parents: parentRows.map(
      ({ userId, staffProfileId, ...rest }): FamilyParentMember => ({
        ...rest,
        hasAccount: userId !== null,
        isStaff: staffProfileId !== null,
      }),
    ),
  }
}

export async function createFamily(input: FamilyCreate): Promise<Family> {
  const client = await db()
  if (input.billingParentId) {
    // A brand-new family has no guardians yet.
    throw smsFieldError(
      'billingParentId',
      'Add guardians to the family before choosing who receives the bill.',
    )
  }
  const now = new Date().toISOString()
  // Two attempts cover a concurrent create taking the same number.
  for (let attempt = 0; attempt < 2; attempt++) {
    const [last] = await client
      .select({ familyNumber: families.familyNumber })
      .from(families)
      .where(like(families.familyNumber, 'FAM-%'))
      .orderBy(desc(sql`CAST(substr(${families.familyNumber}, 5) AS INTEGER)`))
      .limit(1)
    try {
      const [row] = await client
        .insert(families)
        .values({
          ...(familyColumns(input, now) as typeof families.$inferInsert),
          name: input.name,
          familyNumber: nextFamilyNumber(last?.familyNumber),
        })
        .returning()
      return toJsonModel<Family>(row)
    } catch (e) {
      if (!isUniqueViolation(e) || attempt === 1) throw e
    }
  }
  throw smsConflict('Could not allocate a family number. Try again.')
}

export async function updateFamily(
  id: string,
  input: FamilyUpdate,
): Promise<Family> {
  const client = await db()
  await familyOrThrow(client, id)
  await assertBillingParent(client, id, input.billingParentId)
  const now = new Date().toISOString()
  const [row] = await client
    .update(families)
    .set({ ...familyColumns(input, now), updatedAt: now })
    .where(and(eq(families.id, id), activeFamily))
    .returning()
  if (!row) {
    throw smsNotFound('Family not found.')
  }
  return toJsonModel<Family>(row)
}

/** Archives the family and releases its members (records are kept). */
export async function archiveFamily(id: string): Promise<Family> {
  const client = await db()
  await familyOrThrow(client, id)
  const now = new Date().toISOString()
  const results = await runBatch(client, [
    client
      .update(families)
      .set({ deletedAt: now, updatedAt: now, billingParentId: null })
      .where(eq(families.id, id))
      .returning(),
    client
      .update(students)
      .set({ familyId: null, updatedAt: now })
      .where(eq(students.familyId, id)),
    client
      .update(parents)
      .set({ familyId: null, updatedAt: now })
      .where(eq(parents.familyId, id)),
  ])
  const [row] = results[0] as Array<typeof families.$inferSelect>
  return toJsonModel<Family>(row!)
}

export interface FamilyMemberResult {
  family: FamilyDetail
  added: { students: number; parents: number }
}

/**
 * Adds a pupil or guardian. Someone already in another family is refused
 * (remove them there first). Adding a pupil also brings in their linked
 * guardians who have no family yet, unless `includeGuardians` is false.
 */
export async function addFamilyMember(
  familyId: string,
  input: FamilyMemberBody,
): Promise<FamilyMemberResult> {
  const client = await db()
  await familyOrThrow(client, familyId)
  const now = new Date().toISOString()
  const statements: D1BatchItem[] = []
  const added = { students: 0, parents: 0 }

  if (input.kind === 'student') {
    const [student] = await client
      .select({ id: students.id, familyId: students.familyId })
      .from(students)
      .where(and(eq(students.id, input.id), isNull(students.deletedAt)))
      .limit(1)
    if (!student) throw smsNotFound('Student not found.')
    if (student.familyId && student.familyId !== familyId) {
      throw smsConflict(
        'This pupil already belongs to another family. Remove them from it first.',
      )
    }
    if (student.familyId !== familyId) {
      statements.push(
        client
          .update(students)
          .set({ familyId, updatedAt: now })
          .where(eq(students.id, student.id)),
      )
      added.students += 1
    }
    if (input.includeGuardians !== false) {
      const guardians = await client
        .select({ id: parents.id })
        .from(studentParents)
        .innerJoin(parents, eq(studentParents.parentId, parents.id))
        .where(
          and(
            eq(studentParents.studentId, student.id),
            isNull(parents.familyId),
            isNull(parents.deletedAt),
          ),
        )
      if (guardians.length > 0) {
        statements.push(
          client
            .update(parents)
            .set({ familyId, updatedAt: now })
            .where(inArray(parents.id, guardians.map((g) => g.id))),
        )
        added.parents += guardians.length
      }
    }
  } else {
    const [parent] = await client
      .select({ id: parents.id, familyId: parents.familyId })
      .from(parents)
      .where(and(eq(parents.id, input.id), isNull(parents.deletedAt)))
      .limit(1)
    if (!parent) throw smsNotFound('Parent not found.')
    if (parent.familyId && parent.familyId !== familyId) {
      throw smsConflict(
        'This guardian already belongs to another family. Remove them from it first.',
      )
    }
    if (parent.familyId !== familyId) {
      statements.push(
        client
          .update(parents)
          .set({ familyId, updatedAt: now })
          .where(eq(parents.id, parent.id)),
      )
      added.parents += 1
    }
  }

  if (statements.length > 0) {
    statements.push(
      client.update(families).set({ updatedAt: now }).where(eq(families.id, familyId)),
    )
    await runBatch(client, statements)
  }
  return { family: await getFamilyDetail(familyId), added }
}

export async function removeFamilyMember(
  familyId: string,
  kind: 'student' | 'parent',
  memberId: string,
): Promise<FamilyDetail> {
  const client = await db()
  const family = await familyOrThrow(client, familyId)
  const now = new Date().toISOString()
  if (kind === 'student') {
    const [row] = await client
      .update(students)
      .set({ familyId: null, updatedAt: now })
      .where(and(eq(students.id, memberId), eq(students.familyId, familyId)))
      .returning({ id: students.id })
    if (!row) throw smsNotFound('This pupil is not in the family.')
  } else {
    const statements: D1BatchItem[] = [
      client
        .update(parents)
        .set({ familyId: null, updatedAt: now })
        .where(and(eq(parents.id, memberId), eq(parents.familyId, familyId)))
        .returning({ id: parents.id }),
    ]
    if (family.billingParentId === memberId) {
      statements.push(
        client
          .update(families)
          .set({ billingParentId: null, updatedAt: now })
          .where(eq(families.id, familyId)),
      )
    }
    const results = await runBatch(client, statements)
    const rows = results[0] as Array<{ id: string }>
    if (rows.length === 0) throw smsNotFound('This guardian is not in the family.')
  }
  return getFamilyDetail(familyId)
}
