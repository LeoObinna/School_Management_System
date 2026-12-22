/**
 * Fee heads (Phase 3b): the rows of the school's unified bill, their
 * priced options (uniform sizes, transport routes, hours of care), and
 * each pupil's chosen size or service.
 *
 * Heads are retired rather than deleted, so old bills keep their rows.
 * Options are retired the same way: a retired option stops billing but
 * stays on pupils' records until someone picks another.
 */
import { and, asc, eq, ne, sql } from 'drizzle-orm'
import {
  feeHeadOptions,
  feeHeads,
  studentFeeSelections,
  students,
} from '../../database/schema'
import type {
  FeeHeadCreate,
  FeeHeadOptionCreate,
  FeeHeadOptionUpdate,
  FeeHeadUpdate,
  StudentFeeSelectionInput,
} from '../../shared/schemas'
import type { FeeHead, FeeHeadOption, StudentFeeSelection } from '../../shared/types'
import { smsConflict, smsFieldError, smsNotFound } from '../utils/http-errors'
import type { SmsDb } from '../utils/pagination'

async function db(): Promise<SmsDb> {
  return (await import('../utils/db')).db
}

const SECTION_ORDER = sql`CASE ${feeHeads.section} WHEN 'termly' THEN 1 WHEN 'annual' THEN 2 WHEN 'one_off' THEN 3 ELSE 4 END`

export async function listFeeHeads(options: { includeInactive?: boolean } = {}): Promise<FeeHead[]> {
  const client = await db()
  const heads = await client
    .select()
    .from(feeHeads)
    .where(options.includeInactive ? undefined : eq(feeHeads.isActive, true))
    .orderBy(SECTION_ORDER, asc(feeHeads.sortOrder), asc(feeHeads.name))
  const opts = heads.length
    ? await client
        .select()
        .from(feeHeadOptions)
        .orderBy(asc(feeHeadOptions.sortOrder), asc(feeHeadOptions.label))
    : []
  return heads.map((h) => ({
    ...h,
    options: opts
      .filter((o) => o.feeHeadId === h.id && (options.includeInactive || o.isActive))
      .map((o) => ({ ...o }) as FeeHeadOption),
  })) as FeeHead[]
}

async function headOrThrow(client: SmsDb, id: string) {
  const [head] = await client.select().from(feeHeads).where(eq(feeHeads.id, id)).limit(1)
  if (!head) throw smsNotFound('Fee head not found.')
  return head
}

async function assertNameFree(client: SmsDb, name: string, exceptId?: string) {
  const where = exceptId
    ? and(sql`lower(${feeHeads.name}) = lower(${name})`, ne(feeHeads.id, exceptId))
    : sql`lower(${feeHeads.name}) = lower(${name})`
  const [clash] = await client.select({ id: feeHeads.id }).from(feeHeads).where(where).limit(1)
  if (clash) throw smsFieldError('name', 'A fee head with this name already exists.')
}

async function getHead(id: string): Promise<FeeHead> {
  const all = await listFeeHeads({ includeInactive: true })
  const head = all.find((h) => h.id === id)
  if (!head) throw smsNotFound('Fee head not found.')
  return head
}

export async function createFeeHead(input: FeeHeadCreate): Promise<FeeHead> {
  const client = await db()
  await assertNameFree(client, input.name)
  let sortOrder = input.sortOrder
  if (sortOrder === undefined) {
    const [last] = await client
      .select({ max: sql<number>`COALESCE(MAX(${feeHeads.sortOrder}), 0)` })
      .from(feeHeads)
      .where(eq(feeHeads.section, input.section))
    sortOrder = Number(last?.max ?? 0) + 10
  }
  const id = crypto.randomUUID()
  await client.insert(feeHeads).values({
    id,
    name: input.name,
    section: input.section,
    discountable: input.discountable ?? false,
    pricing: input.pricing ?? (input.section === 'other' ? 'option' : 'structure'),
    defaultQuantity: input.defaultQuantity ?? 1,
    sortOrder,
  })
  return getHead(id)
}

export async function updateFeeHead(id: string, input: FeeHeadUpdate): Promise<FeeHead> {
  const client = await db()
  const head = await headOrThrow(client, id)
  if (input.name && input.name.toLowerCase() !== head.name.toLowerCase()) {
    await assertNameFree(client, input.name, id)
  }
  if (input.pricing && input.pricing !== head.pricing) {
    // Switching pricing would silently change who is billed what.
    const [inUse] = await client
      .select({ id: studentFeeSelections.id })
      .from(studentFeeSelections)
      .where(eq(studentFeeSelections.feeHeadId, id))
      .limit(1)
    if (inUse && input.pricing === 'structure') {
      throw smsConflict('Pupils have options chosen for this head. Remove those first.')
    }
  }
  await client
    .update(feeHeads)
    .set({ ...input, updatedAt: new Date().toISOString() })
    .where(eq(feeHeads.id, id))
  return getHead(id)
}

export async function createFeeHeadOption(headId: string, input: FeeHeadOptionCreate): Promise<FeeHead> {
  const client = await db()
  const head = await headOrThrow(client, headId)
  if (head.pricing !== 'option') {
    throw smsConflict('This head is priced in the class fee structures, not by options.')
  }
  let sortOrder = input.sortOrder
  if (sortOrder === undefined) {
    const [last] = await client
      .select({ max: sql<number>`COALESCE(MAX(${feeHeadOptions.sortOrder}), 0)` })
      .from(feeHeadOptions)
      .where(eq(feeHeadOptions.feeHeadId, headId))
    sortOrder = Number(last?.max ?? 0) + 10
  }
  await client.insert(feeHeadOptions).values({
    feeHeadId: headId,
    label: input.label,
    amount: input.amount,
    sortOrder,
  })
  return getHead(headId)
}

export async function updateFeeHeadOption(
  headId: string,
  optionId: string,
  input: FeeHeadOptionUpdate,
): Promise<FeeHead> {
  const client = await db()
  const [option] = await client
    .select({ id: feeHeadOptions.id })
    .from(feeHeadOptions)
    .where(and(eq(feeHeadOptions.id, optionId), eq(feeHeadOptions.feeHeadId, headId)))
    .limit(1)
  if (!option) throw smsNotFound('Option not found.')
  await client
    .update(feeHeadOptions)
    .set({ ...input, updatedAt: new Date().toISOString() })
    .where(eq(feeHeadOptions.id, optionId))
  return getHead(headId)
}

// ---------------------------------------------------------------------------
// A pupil's sizes and services
// ---------------------------------------------------------------------------

async function assertStudent(client: SmsDb, studentId: string) {
  const [student] = await client
    .select({ id: students.id, deletedAt: students.deletedAt })
    .from(students)
    .where(eq(students.id, studentId))
    .limit(1)
  if (!student || student.deletedAt) throw smsNotFound('Pupil not found.')
}

export async function listStudentFeeSelections(studentId: string): Promise<StudentFeeSelection[]> {
  const client = await db()
  await assertStudent(client, studentId)
  const rows = await client
    .select({
      id: studentFeeSelections.id,
      studentId: studentFeeSelections.studentId,
      feeHeadId: studentFeeSelections.feeHeadId,
      feeHeadName: feeHeads.name,
      section: feeHeads.section,
      optionId: studentFeeSelections.optionId,
      optionLabel: feeHeadOptions.label,
      optionAmount: feeHeadOptions.amount,
      optionActive: feeHeadOptions.isActive,
      quantity: studentFeeSelections.quantity,
      notes: studentFeeSelections.notes,
      updatedAt: studentFeeSelections.updatedAt,
    })
    .from(studentFeeSelections)
    .innerJoin(feeHeads, eq(studentFeeSelections.feeHeadId, feeHeads.id))
    .innerJoin(feeHeadOptions, eq(studentFeeSelections.optionId, feeHeadOptions.id))
    .where(eq(studentFeeSelections.studentId, studentId))
    .orderBy(SECTION_ORDER, asc(feeHeads.sortOrder))
  return rows as StudentFeeSelection[]
}

export async function saveStudentFeeSelection(
  studentId: string,
  input: StudentFeeSelectionInput,
  userId: string,
): Promise<StudentFeeSelection[]> {
  const client = await db()
  await assertStudent(client, studentId)
  const head = await headOrThrow(client, input.feeHeadId)
  if (head.pricing !== 'option' || !head.isActive) {
    throw smsFieldError('feeHeadId', 'Sizes and services can only be chosen for option-priced heads.')
  }
  const [option] = await client
    .select({ id: feeHeadOptions.id, isActive: feeHeadOptions.isActive })
    .from(feeHeadOptions)
    .where(and(eq(feeHeadOptions.id, input.optionId), eq(feeHeadOptions.feeHeadId, head.id)))
    .limit(1)
  if (!option || !option.isActive) throw smsFieldError('optionId', 'Choose one of this head’s current options.')
  const now = new Date().toISOString()
  const quantity = input.quantity ?? head.defaultQuantity
  await client
    .insert(studentFeeSelections)
    .values({
      studentId,
      feeHeadId: head.id,
      optionId: option.id,
      quantity,
      notes: input.notes ?? null,
      createdById: userId,
      createdAt: now,
      updatedAt: now,
    })
    .onConflictDoUpdate({
      target: [studentFeeSelections.studentId, studentFeeSelections.feeHeadId],
      set: { optionId: option.id, quantity, notes: input.notes ?? null, updatedAt: now },
    })
  return listStudentFeeSelections(studentId)
}

export async function removeStudentFeeSelection(
  studentId: string,
  feeHeadId: string,
): Promise<StudentFeeSelection[]> {
  const client = await db()
  await client
    .delete(studentFeeSelections)
    .where(and(eq(studentFeeSelections.studentId, studentId), eq(studentFeeSelections.feeHeadId, feeHeadId)))
  return listStudentFeeSelections(studentId)
}
