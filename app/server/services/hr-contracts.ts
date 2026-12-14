/**
 * HR contracts service (requirements §6 / §17 / Phase 6).
 *
 * Contract records are the payroll-facing employment facts. HR drafts
 * and edits them, a separate approver activates them, and termination is
 * recorded as an explicit transition. The service enforces:
 *  - one person per contract (teacher XOR staff profile);
 *  - unique contract numbers;
 *  - only draft/rejected contracts are editable;
 *  - the drafter cannot approve their own contract;
 *  - fixed-term contracts surface as `expired` after their end date.
 */
import {
  and,
  desc,
  eq,
  like,
  or,
  sql,
  type SQL,
} from 'drizzle-orm'
import { alias } from 'drizzle-orm/sqlite-core'
import {
  staffContracts,
  staffProfiles,
  teachers,
  users,
} from '../../database/schema'
import type {
  StaffContractCreate,
  StaffContractDecision,
  StaffContractListQuery,
  StaffContractTerminate,
  StaffContractUpdate,
} from '../../shared/schemas'
import type {
  Paginated,
  StaffContractItem,
  StaffContractStatus,
} from '../../shared/types'
import type { ActorProfile } from '../utils/auth/actor'
import {
  isUniqueViolation,
  smsConflict,
  smsFieldError,
  smsForbidden,
  smsNotFound,
} from '../utils/http-errors'
import type { SmsDb } from '../utils/pagination'
import { toJsonModel } from '../utils/serialize'
import {
  canEditContract,
  canTransitionContract,
  effectiveContractStatus,
  isSelfApproval,
} from './hr-contract-policy'

async function db(): Promise<SmsDb> {
  return (await import('../utils/db')).db
}

function todayIso(): string {
  return new Date().toISOString().slice(0, 10)
}

function contractSelect(client: SmsDb) {
  const approver = alias(users, 'contract_approver')
  const creator = alias(users, 'contract_creator')
  return client
    .select({
      contract: staffContracts,
      teacherFirst: teachers.firstName,
      teacherLast: teachers.lastName,
      teacherNo: teachers.staffNumber,
      staffFirst: staffProfiles.firstName,
      staffLast: staffProfiles.lastName,
      staffNo: staffProfiles.staffNumber,
      approverName: approver.name,
      creatorName: creator.name,
    })
    .from(staffContracts)
    .leftJoin(teachers, eq(staffContracts.teacherId, teachers.id))
    .leftJoin(staffProfiles, eq(staffContracts.staffProfileId, staffProfiles.id))
    .leftJoin(approver, eq(staffContracts.approvedById, approver.id))
    .leftJoin(creator, eq(staffContracts.createdById, creator.id))
}

type ContractRow = {
  contract: typeof staffContracts.$inferSelect
  teacherFirst: string | null
  teacherLast: string | null
  teacherNo: string | null
  staffFirst: string | null
  staffLast: string | null
  staffNo: string | null
  approverName: string | null
  creatorName: string | null
}

function mapContract(row: ContractRow): StaffContractItem {
  const isTeacher = row.contract.personType === 'teacher'
  const first = isTeacher ? row.teacherFirst : row.staffFirst
  const last = isTeacher ? row.teacherLast : row.staffLast
  return toJsonModel<StaffContractItem>({
    ...row.contract,
    status: effectiveContractStatus(
      row.contract.status,
      row.contract.endDate,
      todayIso(),
    ),
    personName: [first, last].filter(Boolean).join(' ') || 'Unknown',
    staffNumber: isTeacher ? row.teacherNo : row.staffNo,
    approvedByName: row.approverName ?? null,
    createdByName: row.creatorName ?? null,
  })
}

async function reloadContract(id: string): Promise<StaffContractItem> {
  const client = await db()
  const [row] = await contractSelect(client)
    .where(eq(staffContracts.id, id))
    .limit(1)
  if (!row) throw smsNotFound('Contract not found.')
  return mapContract(row)
}

export async function listContracts(
  query: StaffContractListQuery,
): Promise<Paginated<StaffContractItem>> {
  const client = await db()
  const filters: Array<SQL | undefined> = [
    query.status ? eq(staffContracts.status, query.status) : undefined,
    query.personType
      ? eq(staffContracts.personType, query.personType)
      : undefined,
    query.personId
      ? or(
          eq(staffContracts.teacherId, query.personId),
          eq(staffContracts.staffProfileId, query.personId),
        )
      : undefined,
    query.search
      ? or(
          like(staffContracts.contractNumber, `%${query.search}%`),
          like(staffContracts.jobTitle, `%${query.search}%`),
        )
      : undefined,
  ]
  const filter = and(...filters)
  const totalRows = await client
    .select({ n: sql<number>`cast(count(*) as integer)` })
    .from(staffContracts)
    .where(filter)
  const total = Number(totalRows[0]?.n) || 0
  const rows = await contractSelect(client)
    .where(filter)
    .orderBy(desc(staffContracts.createdAt))
    .limit(query.perPage)
    .offset((query.page - 1) * query.perPage)
  return {
    data: rows.map(mapContract),
    meta: {
      currentPage: query.page,
      perPage: query.perPage,
      total,
      lastPage: Math.max(1, Math.ceil(total / query.perPage)),
    },
  }
}

export async function getContract(id: string): Promise<StaffContractItem> {
  return reloadContract(id)
}

async function assertPersonExists(
  client: SmsDb,
  input: {
    personType: 'teacher' | 'staff'
    teacherId?: string | null
    staffProfileId?: string | null
  },
): Promise<void> {
  if (input.personType === 'teacher') {
    const [row] = await client
      .select({ id: teachers.id })
      .from(teachers)
      .where(eq(teachers.id, input.teacherId!))
      .limit(1)
    if (!row) throw smsFieldError('teacherId', 'Teacher not found.')
    return
  }
  const [row] = await client
    .select({ id: staffProfiles.id })
    .from(staffProfiles)
    .where(eq(staffProfiles.id, input.staffProfileId!))
    .limit(1)
  if (!row) throw smsFieldError('staffProfileId', 'Staff member not found.')
}

async function assertContractNumberAvailable(
  client: SmsDb,
  contractNumber: string,
  excludeId?: string,
): Promise<void> {
  const rows = await client
    .select({ id: staffContracts.id })
    .from(staffContracts)
    .where(eq(staffContracts.contractNumber, contractNumber))
    .limit(1)
  if (rows[0] && rows[0].id !== excludeId) {
    throw smsFieldError(
      'contractNumber',
      'This contract number is already in use.',
    )
  }
}

export async function createContract(
  input: StaffContractCreate,
  actor: ActorProfile,
): Promise<StaffContractItem> {
  const client = await db()
  await assertPersonExists(client, input)
  await assertContractNumberAvailable(client, input.contractNumber)

  try {
    const [created] = await client
      .insert(staffContracts)
      .values({
        personType: input.personType,
        teacherId: input.personType === 'teacher' ? input.teacherId! : null,
        staffProfileId:
          input.personType === 'staff' ? input.staffProfileId! : null,
        contractNumber: input.contractNumber,
        contractType: input.contractType,
        jobTitle: input.jobTitle,
        department: input.department ?? null,
        startDate: input.startDate,
        endDate: input.endDate ?? null,
        salaryAmount: input.salaryAmount,
        currency: input.currency,
        status: 'draft',
        terms: input.terms ?? null,
        signedAt: input.signedAt ?? null,
        createdById: actor.userId,
      })
      .returning({ id: staffContracts.id })
    if (!created) throw smsFieldError('form', 'Contract could not be saved.')
    return reloadContract(created.id)
  } catch (error) {
    if (isUniqueViolation(error)) {
      throw smsConflict('This contract number is already in use.')
    }
    throw error
  }
}

export async function updateContract(
  id: string,
  input: StaffContractUpdate,
  actor: ActorProfile,
): Promise<StaffContractItem> {
  const client = await db()
  const [existing] = await client
    .select()
    .from(staffContracts)
    .where(eq(staffContracts.id, id))
    .limit(1)
  if (!existing) throw smsNotFound('Contract not found.')
  if (!canEditContract(existing.status)) {
    throw smsConflict(
      'Only a draft or rejected contract can be edited.',
    )
  }
  if (
    input.contractNumber &&
    input.contractNumber !== existing.contractNumber
  ) {
    await assertContractNumberAvailable(client, input.contractNumber, id)
  }

  await client
    .update(staffContracts)
    .set({
      contractNumber: input.contractNumber ?? existing.contractNumber,
      contractType: input.contractType ?? existing.contractType,
      jobTitle: input.jobTitle ?? existing.jobTitle,
      department:
        input.department === undefined ? existing.department : input.department,
      startDate: input.startDate ?? existing.startDate,
      endDate: input.endDate === undefined ? existing.endDate : input.endDate,
      salaryAmount: input.salaryAmount ?? existing.salaryAmount,
      currency: input.currency ?? existing.currency,
      terms: input.terms === undefined ? existing.terms : input.terms,
      signedAt: input.signedAt === undefined ? existing.signedAt : input.signedAt,
      updatedAt: new Date().toISOString(),
    })
    .where(eq(staffContracts.id, id))
  return reloadContract(id)
}

export async function submitContract(
  id: string,
  actor: ActorProfile,
): Promise<StaffContractItem> {
  const client = await db()
  const [existing] = await client
    .select()
    .from(staffContracts)
    .where(eq(staffContracts.id, id))
    .limit(1)
  if (!existing) throw smsNotFound('Contract not found.')
  if (!canTransitionContract(existing.status, 'pending_approval')) {
    throw smsConflict('This contract cannot be submitted for approval.')
  }
  await client
    .update(staffContracts)
    .set({
      status: 'pending_approval',
      rejectedReason: null,
      updatedAt: new Date().toISOString(),
    })
    .where(eq(staffContracts.id, id))
  return reloadContract(id)
}

export async function decideContract(
  id: string,
  input: StaffContractDecision,
  actor: ActorProfile,
): Promise<StaffContractItem> {
  const client = await db()
  const [existing] = await client
    .select()
    .from(staffContracts)
    .where(eq(staffContracts.id, id))
    .limit(1)
  if (!existing) throw smsNotFound('Contract not found.')
  if (existing.status !== 'pending_approval') {
    throw smsConflict('This contract is not awaiting approval.')
  }
  if (isSelfApproval(existing.createdById, actor.userId)) {
    throw smsForbidden('You cannot approve a contract you drafted.')
  }
  const next: StaffContractStatus =
    input.decision === 'approved' ? 'active' : 'rejected'
  if (!canTransitionContract(existing.status, next)) {
    throw smsConflict('This contract cannot make that transition.')
  }
  const now = new Date().toISOString()
  await client
    .update(staffContracts)
    .set({
      status: next,
      approvedById: actor.userId,
      approvedAt: now,
      signedAt:
        input.decision === 'approved'
          ? (input.signedAt ?? existing.signedAt ?? now.slice(0, 10))
          : existing.signedAt,
      rejectedReason:
        input.decision === 'rejected' ? (input.reason ?? null) : null,
      updatedAt: now,
    })
    .where(eq(staffContracts.id, id))
  return reloadContract(id)
}

export async function terminateContract(
  id: string,
  input: StaffContractTerminate,
  actor: ActorProfile,
): Promise<StaffContractItem> {
  const client = await db()
  const [existing] = await client
    .select()
    .from(staffContracts)
    .where(eq(staffContracts.id, id))
    .limit(1)
  if (!existing) throw smsNotFound('Contract not found.')
  if (!canTransitionContract(existing.status, 'terminated')) {
    throw smsConflict('Only an active or expired contract can be terminated.')
  }
  await client
    .update(staffContracts)
    .set({
      status: 'terminated',
      terminatedAt: input.terminatedAt ?? todayIso(),
      terminationReason: input.reason,
      updatedAt: new Date().toISOString(),
    })
    .where(eq(staffContracts.id, id))
  return reloadContract(id)
}
