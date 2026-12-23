/**
 * Finance domain service (README §19, D1 Phase 4b).
 *
 * Fee Structure -> Fee Items -> Invoice -> Invoice Items -> Payment
 * -> Verification -> Receipt.
 *
 * All money is INTEGER kobo (₦1 = 100 kobo) on D1/SQLite, transported
 * and computed as integer kobo end-to-end so no binary float ever
 * touches a fee. Payments are never trusted from the browser: recorded
 * payments start `pending` and only affect an invoice after an explicit
 * verify step (manual reconciliation in Phase 8; gateway webhooks come
 * later but provider_reference/idempotency_key are already reserved).
 */
import { and, asc, desc, eq, inArray, isNull, like, ne, or, sql, type SQL } from 'drizzle-orm'
import {
  chunkRows,
  runBatch,
  type D1BatchItem,
  type SmsDb,
} from '../utils/pagination'
import {
  smsConflict,
  smsFieldError,
  smsForbidden,
  smsNotFound,
  isUniqueViolation,
} from '../utils/http-errors'
import { toJsonList, toJsonModel } from '../utils/serialize'
import {
  academicSessions,
  classes,
  feeItems,
  feeStructures,
  financeApprovalRequests,
  invoiceDiscountApplications,
  invoiceInstalments,
  invoiceItems,
  parents,
  paymentReceipts,
  payments,
  studentDiscounts,
  studentEnrollments,
  studentInvoices,
  studentParents,
  students,
  terms,
  feeHeads,
  ledgerEntries,
  ledgerTransactions,
} from '../../database/schema'
import type {
  FeeItemInput,
  FeeStructureCreate,
  FeeStructureListQuery,
  FeeStructureUpdate,
  FinanceApprovalApprove,
  FinanceApprovalReject,
  FinanceApprovalRequestQuery,
  FinanceSummaryQuery,
  InstalmentPlanCreate,
  InvoiceAdjustmentCreate,
  InvoiceCreate,
  InvoiceListQuery,
  InvoiceUpdate,
  OutstandingQuery,
  PaymentCreate,
  PaymentListQuery,
  PaymentRefund,
  PaymentVerify,
  StudentDiscountCreate,
  StudentDiscountListQuery,
  StudentDiscountUpdate,
} from '../../shared/schemas'
import type {
  FeeStructureDetail,
  FeeItem,
  FinanceApprovalRequest,
  FinanceSummary,
  InvoiceAdjustmentResult,
  InvoiceVoidResult,
  InvoiceDetail,
  InvoiceInstalment,
  InvoiceListItem,
  InvoicePaymentSummary,
  InvoiceStatus,
  OutstandingRow,
  PaymentDetail,
  PaymentListItem,
  PaymentListResult,
  PaymentMethod,
  PaymentReceipt,
  PaymentRefundResult,
  StudentDiscount,
  StudentDiscountWithStudent,
} from '../../shared/types'
import {
  koboToNaira,
  multiplyKobo,
  sumKobo,
} from '../../shared/utils/money'
import {
  allocatePaymentToInstalments,
  computeDiscountBreakdown,
  splitInstalments,
  type DiscountGrant,
} from '../../shared/utils/fee-policies'
import type { AuthContext } from '../utils/auth/context'
import type { H3Event } from 'h3'
import { journalStatements } from './ledger'
import { discountableBase } from '../../shared/utils/billing-policy'
import { createApprovalRequest } from './approvals'
import {
  discountRequiresApproval,
  LEDGER,
  invoiceAdjustmentJournal,
  invoiceIssueJournal,
  invoiceReversalJournal,
  openingBalanceJournal,
  paymentJournal,
  refundJournal,
} from '../../shared/utils/ledger-policy'

async function db(): Promise<SmsDb> {
  return (await import('../utils/db')).db
}

// ---------------------------------------------------------------------------
// Actor
// ---------------------------------------------------------------------------

export interface FinanceActor {
  userId: string
  isAdmin: boolean
  isStaff: boolean
  canVerify: boolean
  /** Second-person approval for large refunds / invoice adjustments. */
  canApproveRefunds: boolean
  /** Owner sign-off for fee-structure changes. */
  canApproveFees: boolean
  parentId: string | null
  childIds: string[]
}

const STAFF_PERMISSIONS = [
  'fees.manage_structure',
  'fees.approve',
  'invoices.create',
  'invoices.update',
  'payments.record',
  'payments.verify',
  'payments.refund',
  'payments.approve',
  'receipts.generate',
  'finance.export',
]

export async function getFinanceActor(
  auth: AuthContext,
): Promise<FinanceActor> {
  const roleSet = new Set(auth.roles)
  const isAdmin = roleSet.has('super_admin') || roleSet.has('admin')
  const isStaff =
    isAdmin ||
    STAFF_PERMISSIONS.some((p) => auth.permissions.includes(p))
  const canVerify =
    isAdmin || auth.permissions.includes('payments.verify')
  const canApproveRefunds =
    isAdmin || auth.permissions.includes('payments.approve')
  const canApproveFees =
    isAdmin || auth.permissions.includes('fees.approve')

  let parentId: string | null = null
  let childIds: string[] = []
  if (!isStaff) {
    const client = await db()
    const [parentRow] = await client
      .select({ id: parents.id })
      .from(parents)
      .where(
        and(eq(parents.userId, auth.user.id), isNull(parents.deletedAt)),
      )
      .limit(1)
    if (parentRow) {
      const pid = parentRow.id
      parentId = pid
      const links = await client
        .select({ studentId: studentParents.studentId })
        .from(studentParents)
        .where(eq(studentParents.parentId, pid))
      childIds = links.map((l) => l.studentId)
    }
  }

  return {
    userId: auth.user.id,
    isAdmin,
    isStaff,
    canVerify,
    canApproveRefunds,
    canApproveFees,
    parentId,
    childIds,
  }
}

function assertStaff(actor: FinanceActor): void {
  if (!actor.isStaff) {
    throw smsForbidden()
  }
}

// ---------------------------------------------------------------------------
// Shared helpers
// ---------------------------------------------------------------------------

const activeStudent = isNull(students.deletedAt)
const PARENT_VISIBLE_INVOICE_STATUSES: InvoiceStatus[] = [
  'issued',
  'partially_paid',
  'paid',
]
const OUTSTANDING_STATUSES: InvoiceStatus[] = [
  'issued',
  'partially_paid',
]

/**
 * Refunds / invoice adjustments above this amount (₦50,000) require a
 * second person holding `payments.approve` (requirements §5.4 / §19.5).
 */
export const DUAL_APPROVAL_THRESHOLD_KOBO = 5_000_000

/**
 * Cash above this (₦200,000), recorded by someone without
 * `payments.approve`, must be confirmed by a different person (security
 * audit, December 2026). Bank transfers are checked against the bank
 * statement instead; owner and admin are exempt.
 */
export const SELF_CONFIRM_CASH_LIMIT_KOBO = 20_000_000

export function needsSecondPerson(
  method: string,
  amountKobo: number,
  actor: Pick<FinanceActor, 'canApproveRefunds'>,
): boolean {
  return method === 'cash' && amountKobo > SELF_CONFIRM_CASH_LIMIT_KOBO && !actor.canApproveRefunds
}

export function requiresDualApproval(amountKobo: number): boolean {
  return amountKobo > DUAL_APPROVAL_THRESHOLD_KOBO
}

export function invoicePaymentStatus(
  balanceKobo: number,
  amountPaidKobo: number,
): InvoiceStatus {
  if (balanceKobo <= 0) return 'paid'
  return amountPaidKobo > 0 ? 'partially_paid' : 'issued'
}

export interface InvoiceWriteOff {
  discount: number
  total: number
  balance: number
  status: InvoiceStatus
}

/**
 * Applies a write-off / correction to an invoice: the amount is added
 * to the discount, removed from the total and the balance. Pure so the
 * kobo arithmetic can be unit-tested without D1.
 */
export function computeInvoiceWriteOff(
  invoice: {
    subtotal: number
    discount: number
    total: number
    amountPaid: number
    balance: number
  },
  amountKobo: number,
): InvoiceWriteOff {
  if (amountKobo <= 0) {
    throw smsFieldError('amount', 'Adjustment amount must be positive.')
  }
  if (amountKobo > invoice.balance) {
    throw smsFieldError(
      'amount',
      'Adjustment cannot exceed the outstanding balance.',
    )
  }
  const newTotal = invoice.total - amountKobo
  if (newTotal < invoice.amountPaid) {
    throw smsFieldError(
      'amount',
      'Adjustment cannot reduce the total below the amount already paid.',
    )
  }
  const newBalance = invoice.balance - amountKobo
  return {
    discount: invoice.discount + amountKobo,
    total: newTotal,
    balance: Math.max(0, newBalance),
    status: invoicePaymentStatus(newBalance, invoice.amountPaid),
  }
}

function isInvoiceOverdue(
  dueDate: string | null,
  balanceKobo: number,
  status: InvoiceStatus,
): boolean {
  if (!dueDate || balanceKobo <= 0) return false
  if (status === 'draft' || status === 'void' || status === 'paid') {
    return false
  }
  const due = new Date(`${dueDate}T23:59:59`).getTime()
  return Number.isFinite(due) && due < Date.now()
}

async function validateSessionTerm(
  client: SmsDb,
  sessionId: string,
  termId?: string | null,
): Promise<void> {
  const [session] = await client
    .select({ id: academicSessions.id })
    .from(academicSessions)
    .where(eq(academicSessions.id, sessionId))
    .limit(1)
  if (!session) {
    throw smsFieldError('sessionId', 'Academic session not found.')
  }
  if (termId) {
    const [term] = await client
      .select({ id: terms.id })
      .from(terms)
      .where(and(eq(terms.id, termId), eq(terms.sessionId, sessionId)))
      .limit(1)
    if (!term) {
      throw smsFieldError('termId', 'Term not found in this session.')
    }
  }
}

async function getActiveStudent(
  client: SmsDb,
  studentId: string,
) {
  const [row] = await client
    .select({
      id: students.id,
      firstName: students.firstName,
      lastName: students.lastName,
      admissionNumber: students.admissionNumber,
    })
    .from(students)
    .where(and(eq(students.id, studentId), activeStudent))
    .limit(1)
  if (!row) {
    throw smsFieldError('studentId', 'Student not found.')
  }
  return row
}

// Sequential, human-readable document numbers, counted BEFORE the
// write batch. D1 serialises writes and the unique index backstops the
// count; a collision (concurrent numbering) is retried by the caller.
export async function allocateDocumentNumber(
  client: SmsDb,
  prefix: 'INV' | 'PAY' | 'RCT',
): Promise<string> {
  const year = new Date().getFullYear()
  const pattern = `${prefix}-${year}-%`
  const sources = {
    INV: {
      table: studentInvoices,
      column: studentInvoices.invoiceNumber,
    },
    PAY: { table: payments, column: payments.paymentReference },
    RCT: {
      table: paymentReceipts,
      column: paymentReceipts.receiptNumber,
    },
  } as const
  const source = sources[prefix]
  const rows = await client
    .select({ n: sql<number>`cast(count(*) as integer)` })
    .from(source.table)
    .where(like(source.column, pattern))
  const n = (Number(rows[0]?.n) || 0) + 1
  return `${prefix}-${year}-${String(n).padStart(4, '0')}`
}

// drizzle's and() is typed as SQL | undefined; collapse to SQL.
function all(conditions: Array<SQL | undefined>): SQL {
  return and(...conditions) ?? sql`true`
}

// Builds a D1 batch around a freshly-allocated document number and runs
// it atomically, retrying the WHOLE number+batch cycle on a unique-index
// collision (e.g. concurrent numbering).
async function runDocNumberBatch(
  client: SmsDb,
  prefix: 'INV' | 'PAY' | 'RCT',
  build: (number: string) => D1BatchItem[],
): Promise<void> {
  for (let attempt = 0; attempt < 5; attempt++) {
    const number = await allocateDocumentNumber(client, prefix)
    try {
      await runBatch(client, build(number))
      return
    } catch (error) {
      if (isUniqueViolation(error) && attempt < 4) {
        continue
      }
      throw error
    }
  }
  throw smsConflict('Could not allocate a unique document number.')
}

// Returns a batch statement that inserts a receipt for `paymentId`
// (allocating the RCT number), or null when a receipt already exists.
// The existence read runs before the batch because D1 batches cannot
// branch on query results. issuedById is null for system-triggered
// receipts (Phase 15 gateway verification).
async function receiptInsert(
  client: SmsDb,
  paymentId: string,
  issuedById: string | null,
): Promise<{ statement: D1BatchItem } | null> {
  const [existing] = await client
    .select({ id: paymentReceipts.id })
    .from(paymentReceipts)
    .where(eq(paymentReceipts.paymentId, paymentId))
    .limit(1)
  if (existing) return null
  const receiptNumber = await allocateDocumentNumber(client, 'RCT')
  // Wrapped in an object on purpose: an async function resolves any
  // thenable it returns, so returning the bare query builder would run the
  // insert on its own, outside the verification batch.
  return {
    statement: client
      .insert(paymentReceipts)
      .values({ receiptNumber, paymentId, issuedById }) as unknown as D1BatchItem,
  }
}

// ---------------------------------------------------------------------------
// Fee structures
// ---------------------------------------------------------------------------

async function structureItems(
  client: SmsDb,
  structureId: string,
): Promise<FeeItem[]> {
  const rows = await client
    .select()
    .from(feeItems)
    .where(eq(feeItems.feeStructureId, structureId))
    .orderBy(asc(feeItems.name))
  return toJsonList<FeeItem>(rows)
}

// sessionId -> classIds the actor's children actively attend.
async function parentClassScope(
  client: SmsDb,
  actor: FinanceActor,
): Promise<Map<string, Set<string>>> {
  const scope = new Map<string, Set<string>>()
  if (actor.childIds.length === 0) return scope
  const rows = await client
    .select({
      sessionId: studentEnrollments.sessionId,
      classId: studentEnrollments.classId,
    })
    .from(studentEnrollments)
    .where(
      and(
        inArray(studentEnrollments.studentId, actor.childIds),
        eq(studentEnrollments.status, 'active'),
      ),
    )
  for (const r of rows) {
    if (!scope.has(r.sessionId)) scope.set(r.sessionId, new Set())
    scope.get(r.sessionId)!.add(r.classId)
  }
  return scope
}

export async function listFeeStructures(
  query: FeeStructureListQuery,
  actor: FinanceActor,
): Promise<{ data: FeeStructureDetail[] }> {
  const client = await db()
  const where: SQL[] = []
  if (query.sessionId) where.push(eq(feeStructures.sessionId, query.sessionId))
  if (query.classId) where.push(eq(feeStructures.classId, query.classId))
  if (query.isActive !== undefined) {
    where.push(eq(feeStructures.isActive, query.isActive))
  }
  if (query.approvalStatus) {
    where.push(eq(feeStructures.approvalStatus, query.approvalStatus))
  }
  // Families only ever see owner-approved structures.
  if (!actor.isStaff) {
    where.push(eq(feeStructures.approvalStatus, 'approved'))
  }
  const rows = await client
    .select({
      structure: feeStructures,
      sessionName: academicSessions.name,
      className: classes.name,
    })
    .from(feeStructures)
    .innerJoin(
      academicSessions,
      eq(feeStructures.sessionId, academicSessions.id),
    )
    .leftJoin(classes, eq(feeStructures.classId, classes.id))
    .where(all(where))
    .orderBy(desc(feeStructures.createdAt))
    .limit(200)

  const classScope = actor.isStaff
    ? null
    : await parentClassScope(client, actor)

  const details: FeeStructureDetail[] = []
  for (const r of rows) {
    if (!actor.isStaff && r.structure.classId) {
      // Parents may only see structures applying to their children's
      // classes (plus class-wide ones, handled by the null branch).
      const allowed = classScope?.get(r.structure.sessionId)
      if (!allowed?.has(r.structure.classId)) continue
    }
    details.push({
      ...toJsonModel<FeeStructureDetail>(r.structure),
      sessionName: r.sessionName,
      className: r.className,
      items: await structureItems(client, r.structure.id),
    })
  }
  return { data: details }
}

export async function getFeeStructure(
  id: string,
  actor: FinanceActor,
): Promise<FeeStructureDetail> {
  const client = await db()
  const [row] = await client
    .select({
      structure: feeStructures,
      sessionName: academicSessions.name,
      className: classes.name,
    })
    .from(feeStructures)
    .innerJoin(
      academicSessions,
      eq(feeStructures.sessionId, academicSessions.id),
    )
    .leftJoin(classes, eq(feeStructures.classId, classes.id))
    .where(eq(feeStructures.id, id))
    .limit(1)
  if (!row) {
    throw smsNotFound('Fee structure not found.')
  }
  if (!actor.isStaff && row.structure.approvalStatus !== 'approved') {
    throw smsNotFound('Fee structure not found.')
  }
  if (!actor.isStaff && row.structure.classId) {
    const scope = await parentClassScope(client, actor)
    const allowed = scope.get(row.structure.sessionId)
    if (!allowed?.has(row.structure.classId)) {
      throw smsNotFound('Fee structure not found.')
    }
  }
  return {
    ...toJsonModel<FeeStructureDetail>(row.structure),
    sessionName: row.sessionName,
    className: row.className,
    items: await structureItems(client, id),
  }
}

/**
 * Approval metadata written alongside every fee-structure mutation.
 * Admin/accountant edits move a structure to `pending`; an owner
 * (`fees.approve`) edit or a fresh owner-created structure is
 * immediately `approved` (requirements §6.5).
 */
function feeApprovalValues(actor: FinanceActor): {
  approvalStatus: 'pending' | 'approved'
  approvedById: string | null
  approvedAt: string | null
  rejectionReason: null
  submittedAt: string
} {
  const now = new Date().toISOString()
  if (actor.canApproveFees) {
    return {
      approvalStatus: 'approved',
      approvedById: actor.userId || null,
      approvedAt: now,
      rejectionReason: null,
      submittedAt: now,
    }
  }
  return {
    approvalStatus: 'pending',
    approvedById: null,
    approvedAt: null,
    rejectionReason: null,
    submittedAt: now,
  }
}

export async function createFeeStructure(
  input: FeeStructureCreate,
  actor: FinanceActor,
): Promise<FeeStructureDetail> {
  const client = await db()
  await validateSessionTerm(client, input.sessionId, input.termId ?? null)
  if (input.classId) {
    const [cls] = await client
      .select({ id: classes.id })
      .from(classes)
      .where(eq(classes.id, input.classId))
      .limit(1)
    if (!cls) throw smsFieldError('classId', 'Class not found.')
  }
  // D1 batch: fee structure (app-generated id) + child fee items.
  const structureId = crypto.randomUUID()
  // 9 bound values per item row (id and created_at included); D1 caps
  // at 100 binds/statement.
  const itemInserts = chunkRows(input.items, 9).map((chunk) => {
    const insert = client.insert(feeItems)
    return insert.values(
      chunk.map((i: FeeItemInput) => ({
        feeStructureId: structureId,
        name: i.name,
        description: i.description ?? null,
        amount: i.amount,
        isOptional: i.isOptional ?? false,
        dueDate: i.dueDate ?? null,
        feeHeadId: i.feeHeadId ?? null,
      })),
    )
  })
  await client.batch([
    client.insert(feeStructures).values({
      id: structureId,
      sessionId: input.sessionId,
      classId: input.classId ?? null,
      termId: input.termId ?? null,
      name: input.name,
      description: input.description ?? null,
      isActive: input.isActive ?? true,
      ...feeApprovalValues(actor),
    }),
    ...itemInserts,
  ])
  return getFeeStructure(structureId, actor)
}

export async function updateFeeStructure(
  id: string,
  input: FeeStructureUpdate,
  actor: FinanceActor,
): Promise<FeeStructureDetail> {
  const client = await db()
  const [existing] = await client
    .select()
    .from(feeStructures)
    .where(eq(feeStructures.id, id))
    .limit(1)
  if (!existing) throw smsNotFound('Fee structure not found.')

  if (input.sessionId || input.termId) {
    await validateSessionTerm(
      client,
      input.sessionId ?? existing.sessionId,
      input.termId ?? null,
    )
  }
  if (input.classId) {
    const [cls] = await client
      .select({ id: classes.id })
      .from(classes)
      .where(eq(classes.id, input.classId))
      .limit(1)
    if (!cls) throw smsFieldError('classId', 'Class not found.')
  }

  const values: Record<string, unknown> = {
    updatedAt: new Date().toISOString(),
    ...feeApprovalValues(actor),
  }
  if (input.sessionId !== undefined) values.sessionId = input.sessionId
  if (input.classId !== undefined) values.classId = input.classId
  if (input.termId !== undefined) values.termId = input.termId
  if (input.name !== undefined) values.name = input.name
  if (input.description !== undefined) {
    values.description = input.description
  }
  if (input.isActive !== undefined) values.isActive = input.isActive
  const statements: D1BatchItem[] = [
    client
      .update(feeStructures)
      .set(values)
      .where(eq(feeStructures.id, id)),
  ]
  if (input.items) {
    statements.push(
      client.delete(feeItems).where(eq(feeItems.feeStructureId, id)),
    )
    // 6 bound columns per item row; D1 caps at 100 binds/statement.
    for (const chunk of chunkRows(input.items, 9)) {
      const insert = client.insert(feeItems)
      statements.push(
        insert.values(
          chunk.map((i) => ({
            feeStructureId: id,
            name: i.name,
            description: i.description ?? null,
            amount: i.amount,
            isOptional: i.isOptional ?? false,
            dueDate: i.dueDate ?? null,
            feeHeadId: i.feeHeadId ?? null,
          })),
        ),
      )
    }
  }
  await runBatch(client, statements)
  return getFeeStructure(id, actor)
}

/** Owner sign-off: a pending structure becomes usable for invoices. */
export async function approveFeeStructure(
  id: string,
  actor: FinanceActor,
): Promise<FeeStructureDetail> {
  if (!actor.canApproveFees) throw smsForbidden()
  const client = await db()
  const [existing] = await client
    .select({ id: feeStructures.id, approvalStatus: feeStructures.approvalStatus })
    .from(feeStructures)
    .where(eq(feeStructures.id, id))
    .limit(1)
  if (!existing) throw smsNotFound('Fee structure not found.')
  await client
    .update(feeStructures)
    .set({
      approvalStatus: 'approved',
      approvedById: actor.userId || null,
      approvedAt: new Date().toISOString(),
      rejectionReason: null,
      updatedAt: new Date().toISOString(),
    })
    .where(eq(feeStructures.id, id))
  return getFeeStructure(id, actor)
}

/** Owner rejection with a reason; the structure stays unusable. */
export async function rejectFeeStructure(
  id: string,
  input: { reason: string },
  actor: FinanceActor,
): Promise<FeeStructureDetail> {
  if (!actor.canApproveFees) throw smsForbidden()
  const client = await db()
  const [existing] = await client
    .select({ id: feeStructures.id })
    .from(feeStructures)
    .where(eq(feeStructures.id, id))
    .limit(1)
  if (!existing) throw smsNotFound('Fee structure not found.')
  await client
    .update(feeStructures)
    .set({
      approvalStatus: 'rejected',
      rejectionReason: input.reason,
      approvedById: actor.userId || null,
      approvedAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    })
    .where(eq(feeStructures.id, id))
  return getFeeStructure(id, actor)
}

export async function addFeeItem(
  structureId: string,
  input: FeeItemInput,
  actor: FinanceActor,
): Promise<FeeStructureDetail> {
  const client = await db()
  const [structure] = await client
    .select({ id: feeStructures.id })
    .from(feeStructures)
    .where(eq(feeStructures.id, structureId))
    .limit(1)
  if (!structure) throw smsNotFound('Fee structure not found.')
  await client.batch([
    client.insert(feeItems).values({
      feeStructureId: structureId,
      name: input.name,
      description: input.description ?? null,
      amount: input.amount,
      isOptional: input.isOptional ?? false,
      dueDate: input.dueDate ?? null,
      feeHeadId: input.feeHeadId ?? null,
    }),
    client
      .update(feeStructures)
      .set({ ...feeApprovalValues(actor), updatedAt: new Date().toISOString() })
      .where(eq(feeStructures.id, structureId)),
  ])
  return getFeeStructure(structureId, actor)
}

export async function updateFeeItem(
  structureId: string,
  itemId: string,
  input: FeeItemInput,
  actor: FinanceActor,
): Promise<FeeStructureDetail> {
  const client = await db()
  const [item] = await client
    .select({ id: feeItems.id })
    .from(feeItems)
    .where(
      and(
        eq(feeItems.id, itemId),
        eq(feeItems.feeStructureId, structureId),
      ),
    )
    .limit(1)
  if (!item) throw smsNotFound('Fee item not found.')
  await client.batch([
    client
      .update(feeItems)
      .set({
        name: input.name,
        description: input.description ?? null,
        amount: input.amount,
        isOptional: input.isOptional ?? false,
        dueDate: input.dueDate ?? null,
        feeHeadId: input.feeHeadId ?? null,
      })
      .where(eq(feeItems.id, itemId)),
    client
      .update(feeStructures)
      .set({ ...feeApprovalValues(actor), updatedAt: new Date().toISOString() })
      .where(eq(feeStructures.id, structureId)),
  ])
  return getFeeStructure(structureId, actor)
}

export async function deleteFeeItem(
  structureId: string,
  itemId: string,
  actor: FinanceActor,
): Promise<{ message: string }> {
  const client = await db()
  const [item] = await client
    .select({ id: feeItems.id })
    .from(feeItems)
    .where(
      and(
        eq(feeItems.id, itemId),
        eq(feeItems.feeStructureId, structureId),
      ),
    )
    .limit(1)
  if (!item) throw smsNotFound('Fee item not found.')
  await client.batch([
    client.delete(feeItems).where(eq(feeItems.id, itemId)),
    client
      .update(feeStructures)
      .set({ ...feeApprovalValues(actor), updatedAt: new Date().toISOString() })
      .where(eq(feeStructures.id, structureId)),
  ])
  return { message: 'Fee item removed.' }
}

// ---------------------------------------------------------------------------
// Invoices
// ---------------------------------------------------------------------------

interface JoinedInvoiceRow {
  invoice: typeof studentInvoices.$inferSelect
  firstName: string
  lastName: string
  admissionNumber: string
  sessionName: string
  termName: string | null
  className: string | null
}

async function invoiceJoinedQuery(
  client: SmsDb,
  where: SQL,
): Promise<JoinedInvoiceRow[]> {
  return client
    .select({
      invoice: studentInvoices,
      firstName: students.firstName,
      lastName: students.lastName,
      admissionNumber: students.admissionNumber,
      sessionName: academicSessions.name,
      termName: terms.name,
      className: classes.name,
    })
    .from(studentInvoices)
    .innerJoin(students, eq(studentInvoices.studentId, students.id))
    .innerJoin(
      academicSessions,
      eq(studentInvoices.sessionId, academicSessions.id),
    )
    .leftJoin(terms, eq(studentInvoices.termId, terms.id))
    .leftJoin(
      studentEnrollments,
      and(
        eq(studentEnrollments.studentId, studentInvoices.studentId),
        eq(studentEnrollments.sessionId, studentInvoices.sessionId),
        eq(studentEnrollments.status, 'active'),
      ),
    )
    .leftJoin(classes, eq(studentEnrollments.classId, classes.id))
    .where(where)
}

function mapInvoiceRow(row: JoinedInvoiceRow): InvoiceListItem {
  const overdue = isInvoiceOverdue(
    row.invoice.dueDate,
    row.invoice.balance,
    row.invoice.status,
  )
  return {
    ...toJsonModel<InvoiceListItem>(row.invoice),
    studentName: `${row.firstName} ${row.lastName}`.trim(),
    admissionNumber: row.admissionNumber,
    className: row.className,
    sessionName: row.sessionName,
    termName: row.termName,
    overdue,
  }
}

export async function listInvoices(
  query: InvoiceListQuery,
  actor: FinanceActor,
): Promise<{ data: InvoiceListItem[] }> {
  const client = await db()
  const where: SQL[] = []
  if (query.sessionId) {
    where.push(eq(studentInvoices.sessionId, query.sessionId))
  }
  if (query.termId) where.push(eq(studentInvoices.termId, query.termId))
  if (query.studentId) {
    where.push(eq(studentInvoices.studentId, query.studentId))
  }
  if (query.status && query.status !== 'overdue') {
    where.push(eq(studentInvoices.status, query.status))
  }

  if (!actor.isStaff) {
    if (actor.childIds.length === 0) return { data: [] }
    where.push(inArray(studentInvoices.studentId, actor.childIds))
    where.push(
      inArray(studentInvoices.status, PARENT_VISIBLE_INVOICE_STATUSES),
    )
    if (query.studentId && !actor.childIds.includes(query.studentId)) {
      throw smsForbidden()
    }
  }

  const rows = await invoiceJoinedQuery(client, all(where))
  // Enrollment joins can duplicate an invoice; keep the first row with a
  // className and preserve the newest-first order.
  const seen = new Map<string, InvoiceListItem>()
  for (const r of rows) {
    const mapped = mapInvoiceRow(r)
    const existing = seen.get(mapped.id)
    if (!existing) {
      seen.set(mapped.id, mapped)
    } else if (!existing.className && mapped.className) {
      seen.set(mapped.id, { ...existing, className: mapped.className })
    }
  }
  let items = [...seen.values()]
  if (query.status === 'overdue') {
    items = items.filter((i) => i.overdue)
  }
  items.sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1))
  return { data: items.slice(0, 500) }
}

async function loadInvoiceRow(
  client: SmsDb,
  id: string,
): Promise<JoinedInvoiceRow | null> {
  const rows = await invoiceJoinedQuery(client, eq(studentInvoices.id, id))
  return rows[0] ?? null
}

export async function getInvoice(
  id: string,
  actor: FinanceActor,
): Promise<InvoiceDetail> {
  const client = await db()
  const row = await loadInvoiceRow(client, id)
  if (!row) throw smsNotFound('Invoice not found.')

  if (
    !actor.isStaff &&
    (!actor.childIds.includes(row.invoice.studentId) ||
      !PARENT_VISIBLE_INVOICE_STATUSES.includes(row.invoice.status))
  ) {
    throw smsNotFound('Invoice not found.')
  }

  const [itemRows, paymentRows] = await Promise.all([
    client
      .select()
      .from(invoiceItems)
      .where(eq(invoiceItems.invoiceId, id))
      .orderBy(asc(invoiceItems.createdAt)),
    client
      .select({
        id: payments.id,
        paymentReference: payments.paymentReference,
        amount: payments.amount,
        method: payments.method,
        status: payments.status,
        paidAt: payments.paidAt,
        createdAt: payments.createdAt,
        receiptNumber: paymentReceipts.receiptNumber,
      })
      .from(payments)
      .leftJoin(
        paymentReceipts,
        eq(paymentReceipts.paymentId, payments.id),
      )
      .where(
        all([
          eq(payments.invoiceId, id),
          // Parents/students only see verified/refunded payments.
          actor.isStaff
            ? undefined
            : inArray(payments.status, ['verified', 'refunded']),
        ]),
      )
      .orderBy(desc(payments.createdAt)),
  ])

  return {
    ...mapInvoiceRow(row),
    items: toJsonList<InvoiceDetail['items'][number]>(itemRows),
    payments: toJsonList<InvoicePaymentSummary>(paymentRows),
  }
}

// Materialize line items from a fee structure (non-optional items by
// default; explicit feeItemIds overrides the selection).
async function itemsFromStructure(
  client: SmsDb,
  input: InvoiceCreate,
  studentId: string,
): Promise<
  { feeItemId: string; feeHeadId?: string; description: string; quantity: number; unitAmount: number }[]
> {
  const [structure] = await client
    .select()
    .from(feeStructures)
    .where(
      and(
        eq(feeStructures.id, input.feeStructureId!),
        eq(feeStructures.isActive, true),
        eq(feeStructures.approvalStatus, 'approved'),
      ),
    )
    .limit(1)
  if (!structure) {
    throw smsFieldError('feeStructureId', 'Fee structure not found.')
  }
  if (structure.classId) {
    const [enrollment] = await client
      .select({ id: studentEnrollments.id })
      .from(studentEnrollments)
      .where(
        and(
          eq(studentEnrollments.studentId, studentId),
          eq(studentEnrollments.sessionId, input.sessionId),
          eq(studentEnrollments.classId, structure.classId),
          eq(studentEnrollments.status, 'active'),
        ),
      )
      .limit(1)
    if (!enrollment) {
      throw smsFieldError(
        'feeStructureId',
        'The student is not enrolled in the class this fee structure applies to.',
      )
    }
  }
  const rows = await client
    .select()
    .from(feeItems)
    .where(eq(feeItems.feeStructureId, structure.id))
  const selected = input.feeItemIds?.length
    ? rows.filter((r) => input.feeItemIds!.includes(r.id))
    : rows.filter((r) => !r.isOptional)
  if (selected.length === 0) {
    throw smsFieldError('feeItemIds', 'No fee items selected.')
  }
  return selected.map((r) => ({
    feeItemId: r.id,
    feeHeadId: r.feeHeadId ?? undefined,
    description: r.name,
    quantity: 1,
    unitAmount: r.amount,
  }))
}

interface PreparedLine {
  feeItemId: string | null
  feeHeadId: string | null
  description: string
  quantity: number
  unitAmount: number
  lineTotal: number
}

function prepareLines(
  raw: {
    feeItemId?: string
    feeHeadId?: string | null
    description: string
    quantity?: number
    unitAmount: number
  }[],
): PreparedLine[] {
  return raw.map((i) => {
    const quantity = i.quantity ?? 1
    return {
      feeItemId: i.feeItemId ?? null,
      feeHeadId: i.feeHeadId ?? null,
      description: i.description,
      quantity,
      unitAmount: i.unitAmount,
      lineTotal: multiplyKobo(i.unitAmount, quantity),
    }
  })
}

function invoiceTotals(
  lines: PreparedLine[],
  discount: number,
  tax: number,
): { subtotal: number; total: number } {
  const subtotal = sumKobo(...lines.map((l) => l.lineTotal))
  if (discount > subtotal) {
    throw smsFieldError('discount', 'Discount cannot exceed the subtotal.')
  }
  const total = subtotal - discount + tax
  if (total < 0) {
    throw smsFieldError('tax', 'Invoice total cannot be negative.')
  }
  return { subtotal, total }
}

export type InvoiceKind = 'manual' | 'term_fees' | 'charge' | 'opening_balance'

export async function createInvoice(
  input: InvoiceCreate,
  actor: FinanceActor,
  event?: H3Event | null,
  options: { kind?: InvoiceKind; applyAutoDiscounts?: boolean } = {},
): Promise<InvoiceDetail> {
  assertStaff(actor)
  const client = await db()
  await getActiveStudent(client, input.studentId)
  await validateSessionTerm(client, input.sessionId, input.termId ?? null)

  const rawLines = input.feeStructureId
    ? await itemsFromStructure(client, input, input.studentId)
    : input.items ?? []
  const lines = prepareLines(rawLines)

  // Automatic discounts (scholarships + sibling) are resolved at invoice
  // generation (requirements §5.4 / §16.1) and capped so the combined
  // manual + automatic discount never exceeds the subtotal.
  const subtotal = sumKobo(...lines.map((l) => l.lineTotal))
  const manualDiscount = input.discount ?? 0
  if (manualDiscount > subtotal) {
    throw smsFieldError('discount', 'Discount cannot exceed the subtotal.')
  }
  const autoCap = subtotal - manualDiscount
  // One-off charges (uniform, books, levies) and opening balances are
  // billed as stated: scholarships and sibling discounts apply to fees.
  const applyAuto = options.applyAutoDiscounts !== false
  const [grants, siblingCount] = applyAuto
    ? await Promise.all([
        getActiveDiscountGrants(client, input.studentId, input.sessionId),
        countSiblingsInSession(client, input.studentId, input.sessionId),
      ])
    : [[], 0]
  const { getSchoolSettings } = await import('./school-settings')
  const settings = event ? await getSchoolSettings(event) : null
  // Sibling discounts and scholarships are worked out on discountable
  // heads only (tuition); invoices without heads keep the whole subtotal.
  const headIds = [...new Set(lines.map((l) => l.feeHeadId).filter((h): h is string => !!h))]
  const discountableIds = new Set(
    headIds.length
      ? (
          await client
            .select({ id: feeHeads.id })
            .from(feeHeads)
            .where(and(inArray(feeHeads.id, headIds), eq(feeHeads.discountable, true)))
        ).map((h) => h.id)
      : [],
  )
  const auto = computeDiscountBreakdown({
    subtotalKobo: Math.min(autoCap, discountableBase(lines, discountableIds)),
    grants,
    siblingDiscountPercent: settings?.siblingDiscountPercent ?? 0,
    hasSibling: siblingCount > 0,
  })
  const combinedDiscount = manualDiscount + auto.totalDiscountKobo

  const totals = invoiceTotals(lines, combinedDiscount, input.tax ?? 0)

  const invoiceId = crypto.randomUUID()
  // 9 bound values per invoice line (id and created_at included); D1
  // caps at 100 binds/statement.
  const lineInserts = chunkRows(lines, 9).map((chunk) => {
    const insert = client.insert(invoiceItems)
    return insert.values(
      chunk.map((l) => ({
        invoiceId,
        feeItemId: l.feeItemId,
        feeHeadId: l.feeHeadId,
        description: l.description,
        quantity: l.quantity,
        unitAmount: l.unitAmount,
        lineTotal: l.lineTotal,
      })),
    )
  })
  const discountInserts = chunkRows(auto.lines, 5).map((chunk) =>
    client.insert(invoiceDiscountApplications).values(
      chunk.map((l) => ({
        invoiceId,
        studentDiscountId: l.studentDiscountId,
        type: l.type,
        description: l.description,
        amountKobo: l.amountKobo,
      })),
    ),
  )
  await runDocNumberBatch(client, 'INV', (invoiceNumber) => {
    const headerValues = {
      id: invoiceId,
      invoiceNumber,
      studentId: input.studentId,
      sessionId: input.sessionId,
      termId: input.termId ?? null,
      issueDate: input.issueDate,
      dueDate: input.dueDate ?? null,
      subtotal: totals.subtotal,
      discount: combinedDiscount,
      tax: input.tax ?? 0,
      total: totals.total,
      amountPaid: 0,
      balance: totals.total,
      status: 'draft' as const,
      kind: options.kind ?? 'manual',
      notes: input.notes ?? null,
      createdById: actor.userId,
    }
    const invoiceInsert = client.insert(studentInvoices)
    const header = invoiceInsert.values(headerValues)
    return [header, ...lineInserts, ...discountInserts]
  })
  return getInvoice(invoiceId, actor)
}

export async function updateInvoice(
  id: string,
  input: InvoiceUpdate,
  actor: FinanceActor,
): Promise<InvoiceDetail> {
  assertStaff(actor)
  const client = await db()
  const [existing] = await client
    .select()
    .from(studentInvoices)
    .where(eq(studentInvoices.id, id))
    .limit(1)
  if (!existing) throw smsNotFound('Invoice not found.')
  if (existing.status !== 'draft') {
    throw smsConflict('Only draft invoices can be edited.')
  }

  let lines: PreparedLine[] | null = null
  if (input.items) {
    lines = prepareLines(input.items)
  } else {
    const rows = await client
      .select()
      .from(invoiceItems)
      .where(eq(invoiceItems.invoiceId, id))
    lines = prepareLines(
      rows.map((r) => ({
        feeItemId: r.feeItemId ?? undefined,
        feeHeadId: r.feeHeadId,
        description: r.description,
        quantity: r.quantity,
        unitAmount: r.unitAmount,
      })),
    )
  }

  const discount = input.discount ?? existing.discount
  const tax = input.tax ?? existing.tax
  const totals = invoiceTotals(lines, discount, tax)

  const statements: D1BatchItem[] = [
    client
      .update(studentInvoices)
      .set({
        termId:
          input.termId !== undefined ? input.termId : existing.termId,
        issueDate: input.issueDate ?? existing.issueDate,
        dueDate: input.dueDate !== undefined ? input.dueDate : existing.dueDate,
        notes: input.notes !== undefined ? input.notes : existing.notes,
        discount,
        tax,
        subtotal: totals.subtotal,
        total: totals.total,
        balance: totals.total,
        updatedAt: new Date().toISOString(),
      })
      .where(eq(studentInvoices.id, id)),
  ]
  if (input.items) {
    statements.push(
      client.delete(invoiceItems).where(eq(invoiceItems.invoiceId, id)),
    )
    // 9 bound values per invoice line (id and created_at included); D1
  // caps at 100 binds/statement.
    for (const chunk of chunkRows(input.items!, 9)) {
      const insert = client.insert(invoiceItems)
      statements.push(
        insert.values(
          chunk.map((i) => {
            const quantity = i.quantity ?? 1
            return {
              invoiceId: id,
              feeItemId: i.feeItemId ?? null,
              feeHeadId: i.feeHeadId ?? null,
              description: i.description,
              quantity,
              unitAmount: i.unitAmount,
              lineTotal: multiplyKobo(i.unitAmount, quantity),
            }
          }),
        ),
      )
    }
  }
  await runBatch(client, statements)
  return getInvoice(id, actor)
}

export async function issueInvoice(
  id: string,
  actor: FinanceActor,
): Promise<InvoiceDetail> {
  assertStaff(actor)
  const client = await db()
  const [existing] = await client
    .select({
      id: studentInvoices.id,
      status: studentInvoices.status,
      total: studentInvoices.total,
      invoiceNumber: studentInvoices.invoiceNumber,
      kind: studentInvoices.kind,
    })
    .from(studentInvoices)
    .where(eq(studentInvoices.id, id))
    .limit(1)
  if (!existing) throw smsNotFound('Invoice not found.')
  if (existing.status !== 'draft') {
    throw smsConflict('Only draft invoices can be issued.')
  }
  const now = new Date().toISOString()
  // Issuing recognises the receivable and the fee income in one journal;
  // the update and the posting commit together.
  const { statements: journal } = journalStatements(client, {
    idempotencyKey: `invoice:${id}:issue`,
    sourceType: 'invoice',
    sourceId: id,
    memo: `Invoice ${existing.invoiceNumber} issued`,
    postedById: actor.userId,
    postedAt: now,
    // Opening balances are old debt, not this term's income.
    lines: (existing.kind === 'opening_balance'
      ? openingBalanceJournal
      : invoiceIssueJournal)(existing.total, `Invoice ${existing.invoiceNumber}`),
  })
  await runBatch(client, [
    client
      .update(studentInvoices)
      .set({ status: 'issued', updatedAt: now })
      .where(eq(studentInvoices.id, id)),
    ...journal,
  ])
  return getInvoice(id, actor)
}

/**
 * Voids a bill. A draft, or an issued bill owing at most the approval
 * threshold (₦50,000), is voided at once. A larger issued bill is sent
 * to a second person holding `payments.approve`, exactly like a large
 * adjustment; voiding was a way round that limit (security audit,
 * December 2026).
 */
export async function voidInvoice(
  id: string,
  actor: FinanceActor,
  reason: string,
): Promise<InvoiceVoidResult> {
  assertStaff(actor)
  const client = await db()
  const existing = await loadVoidableInvoice(client, id)
  if (
    existing.status !== 'draft' &&
    requiresDualApproval(existing.balance) &&
    !actor.canApproveRefunds
  ) {
    const [pending] = await client
      .select({ id: financeApprovalRequests.id })
      .from(financeApprovalRequests)
      .where(
        and(
          eq(financeApprovalRequests.type, 'invoice_void'),
          eq(financeApprovalRequests.invoiceId, id),
          eq(financeApprovalRequests.status, 'pending'),
        ),
      )
      .limit(1)
    if (pending) {
      throw smsConflict('A request to void this bill is already waiting for approval.')
    }
    const request = await insertApprovalRequest({
      type: 'invoice_void',
      invoiceId: id,
      paymentId: null,
      amount: existing.balance,
      reason,
      requestedById: actor.userId,
    })
    return { requiresApproval: true, request }
  }
  await applyInvoiceVoid(client, existing, actor.userId)
  return { requiresApproval: false, invoice: await getInvoice(id, actor) }
}

async function loadVoidableInvoice(client: SmsDb, id: string) {
  const [existing] = await client
    .select({
      id: studentInvoices.id,
      status: studentInvoices.status,
      amountPaid: studentInvoices.amountPaid,
      balance: studentInvoices.balance,
      invoiceNumber: studentInvoices.invoiceNumber,
    })
    .from(studentInvoices)
    .where(eq(studentInvoices.id, id))
    .limit(1)
  if (!existing) throw smsNotFound('Invoice not found.')
  if (existing.status === 'void') {
    throw smsConflict('Invoice is already void.')
  }
  if (existing.status === 'paid') {
    throw smsConflict('Refund all payments before voiding a paid invoice.')
  }
  if (existing.amountPaid > 0) {
    throw smsConflict(
      'Invoice has recorded payments; refund them before voiding.',
    )
  }
  return existing
}

async function applyInvoiceVoid(
  client: SmsDb,
  existing: { id: string; invoiceNumber: string; balance: number },
  postedById: string,
): Promise<void> {
  const now = new Date().toISOString()
  // Voiding an issued invoice takes its receivable back off the books;
  // previously the issue journal was left standing.
  const reversal = await invoiceReversalStatements(client, {
    invoiceId: existing.id,
    invoiceNumber: existing.invoiceNumber,
    amountKobo: existing.balance,
    reason: 'void',
    postedById,
    postedAt: now,
  })
  await runBatch(client, [
    client
      .update(studentInvoices)
      .set({ status: 'void', updatedAt: now })
      .where(eq(studentInvoices.id, existing.id)),
    ...reversal,
  ])
}

/**
 * Journal statements that reverse an issued invoice's outstanding
 * receivable. The credit goes back to whichever account the issue journal
 * credited (fee income, or retained surplus for opening balances). Empty
 * when the invoice was never posted (a draft) or nothing is outstanding.
 */
export async function invoiceReversalStatements(
  client: SmsDb,
  input: {
    invoiceId: string
    invoiceNumber: string
    amountKobo: number
    reason: 'void' | 'import_undo'
    postedById: string | null
    postedAt: string
  },
): Promise<D1BatchItem[]> {
  if (input.amountKobo <= 0) return []
  const credited = await client
    .select({ accountId: ledgerEntries.accountId })
    .from(ledgerEntries)
    .innerJoin(ledgerTransactions, eq(ledgerEntries.transactionId, ledgerTransactions.id))
    .where(
      and(
        eq(ledgerTransactions.idempotencyKey, `invoice:${input.invoiceId}:issue`),
        sql`${ledgerEntries.creditKobo} > 0`,
        ne(ledgerEntries.accountId, LEDGER.receivable),
      ),
    )
    .limit(1)
  if (!credited[0]) return []
  const memo = input.reason === 'void'
    ? `Invoice ${input.invoiceNumber} voided`
    : `Invoice ${input.invoiceNumber} removed with its import batch`
  return journalStatements(client, {
    idempotencyKey: `invoice:${input.invoiceId}:${input.reason}`,
    sourceType: 'invoice',
    sourceId: input.invoiceId,
    memo,
    postedById: input.postedById,
    postedAt: input.postedAt,
    lines: invoiceReversalJournal(input.amountKobo, credited[0].accountId, memo),
  }).statements
}

// ---------------------------------------------------------------------------
// Payments
// ---------------------------------------------------------------------------

export async function listPayments(
  query: PaymentListQuery,
  actor: FinanceActor,
): Promise<PaymentListResult> {
  const client = await db()
  const where: SQL[] = []
  if (query.invoiceId) where.push(eq(payments.invoiceId, query.invoiceId))
  if (query.studentId) where.push(eq(payments.studentId, query.studentId))
  if (query.method) where.push(eq(payments.method, query.method))
  if (query.status) where.push(eq(payments.status, query.status))
  if (query.sessionId) {
    where.push(eq(studentInvoices.sessionId, query.sessionId))
  }
  if (query.dateFrom) {
    where.push(
      sql`substr(coalesce(${payments.paidAt}, ${payments.createdAt}), 1, 10) >= ${query.dateFrom}`,
    )
  }
  if (query.dateTo) {
    where.push(
      sql`substr(coalesce(${payments.paidAt}, ${payments.createdAt}), 1, 10) <= ${query.dateTo}`,
    )
  }
  if (query.search?.trim()) {
    const pattern = `%${query.search.trim()}%`
    where.push(
      or(
        like(payments.paymentReference, pattern),
        like(payments.providerReference, pattern),
        like(studentInvoices.invoiceNumber, pattern),
        like(students.admissionNumber, pattern),
        like(students.firstName, pattern),
        like(students.lastName, pattern),
      )!,
    )
  }

  if (!actor.isStaff) {
    where.push(inArray(payments.status, ['verified', 'refunded']))
    if (query.studentId && !actor.childIds.includes(query.studentId)) {
      throw smsForbidden()
    }
    if (actor.childIds.length === 0) {
      return {
        data: [],
        meta: {
          currentPage: query.page,
          perPage: query.perPage,
          total: 0,
          lastPage: 1,
        },
        summary: { pendingCount: 0, verifiedAmount: 0, refundedAmount: 0 },
      }
    }
    where.push(inArray(payments.studentId, actor.childIds))
  }

  const filter = all(where)
  const countRows = await client
    .select({ total: sql<number>`cast(count(*) as integer)` })
    .from(payments)
    .innerJoin(students, eq(payments.studentId, students.id))
    .innerJoin(studentInvoices, eq(payments.invoiceId, studentInvoices.id))
    .where(filter)
  const total = Number(countRows[0]?.total ?? 0)

  const summaryRows = await client
    .select({
      pendingCount: sql<number>`cast(coalesce(sum(case when ${payments.status} = 'pending' then 1 else 0 end), 0) as integer)`,
      verifiedAmount: sql<number>`cast(coalesce(sum(case when ${payments.status} = 'verified' then ${payments.amount} else 0 end), 0) as integer)`,
      refundedAmount: sql<number>`cast(coalesce(sum(case when ${payments.status} = 'refunded' then ${payments.amount} else 0 end), 0) as integer)`,
    })
    .from(payments)
    .innerJoin(students, eq(payments.studentId, students.id))
    .innerJoin(studentInvoices, eq(payments.invoiceId, studentInvoices.id))
    .where(filter)

  const rows = await client
    .select({
      payment: payments,
      firstName: students.firstName,
      lastName: students.lastName,
      admissionNumber: students.admissionNumber,
      invoiceNumber: studentInvoices.invoiceNumber,
      receiptNumber: paymentReceipts.receiptNumber,
    })
    .from(payments)
    .innerJoin(students, eq(payments.studentId, students.id))
    .innerJoin(studentInvoices, eq(payments.invoiceId, studentInvoices.id))
    .leftJoin(paymentReceipts, eq(paymentReceipts.paymentId, payments.id))
    .where(filter)
    .orderBy(desc(payments.createdAt))
    .limit(query.perPage)
    .offset((query.page - 1) * query.perPage)

  return {
    data: rows.map((r) => ({
      ...toJsonModel<PaymentListItem>(r.payment),
      studentName: `${r.firstName} ${r.lastName}`.trim(),
      admissionNumber: r.admissionNumber,
      invoiceNumber: r.invoiceNumber,
      receiptNumber: r.receiptNumber,
    })),
    meta: {
      currentPage: query.page,
      perPage: query.perPage,
      total,
      lastPage: Math.max(1, Math.ceil(total / query.perPage)),
    },
    summary: {
      pendingCount: Number(summaryRows[0]?.pendingCount ?? 0),
      verifiedAmount: Number(summaryRows[0]?.verifiedAmount ?? 0),
      refundedAmount: Number(summaryRows[0]?.refundedAmount ?? 0),
    },
  }
}

export async function getPayment(
  id: string,
  actor: FinanceActor,
): Promise<PaymentDetail> {
  const client = await db()
  const [row] = await client
    .select({
      payment: payments,
      firstName: students.firstName,
      lastName: students.lastName,
      admissionNumber: students.admissionNumber,
      invoiceNumber: studentInvoices.invoiceNumber,
    })
    .from(payments)
    .innerJoin(students, eq(payments.studentId, students.id))
    .innerJoin(studentInvoices, eq(payments.invoiceId, studentInvoices.id))
    .where(eq(payments.id, id))
    .limit(1)
  if (!row) throw smsNotFound('Payment not found.')

  const [receiptRow] = await client
    .select()
    .from(paymentReceipts)
    .where(eq(paymentReceipts.paymentId, id))
    .limit(1)

  if (
    !actor.isStaff &&
    (!actor.childIds.includes(row.payment.studentId) ||
      !['verified', 'refunded'].includes(row.payment.status))
  ) {
    throw smsNotFound('Payment not found.')
  }

  return {
    ...toJsonModel<PaymentDetail>(row.payment),
    studentName: `${row.firstName} ${row.lastName}`.trim(),
    admissionNumber: row.admissionNumber,
    invoiceNumber: row.invoiceNumber,
    receipt: receiptRow ? toJsonModel<PaymentReceipt>(receiptRow) : null,
  }
}

export async function getPaymentReceipt(
  paymentId: string,
  actor: FinanceActor,
): Promise<PaymentReceipt> {
  const client = await db()
  const [payment] = await client
    .select({
      id: payments.id,
      studentId: payments.studentId,
      status: payments.status,
    })
    .from(payments)
    .where(eq(payments.id, paymentId))
    .limit(1)
  if (!payment) throw smsNotFound('Payment not found.')
  if (
    !actor.isStaff &&
    (!actor.childIds.includes(payment.studentId) ||
      !['verified', 'refunded'].includes(payment.status))
  ) {
    throw smsNotFound('Payment not found.')
  }
  const [receipt] = await client
    .select()
    .from(paymentReceipts)
    .where(eq(paymentReceipts.paymentId, paymentId))
    .limit(1)
  if (!receipt) throw smsNotFound('No receipt has been issued for this payment.')
  return toJsonModel<PaymentReceipt>(receipt)
}

export async function recordPayment(
  input: PaymentCreate,
  actor: FinanceActor,
  options: {
    /** The whole counter payment, when one payment is split across bills. */
    counterTotalKobo?: number
  } = {},
): Promise<PaymentDetail> {
  assertStaff(actor)
  if (input.verifyImmediately && !actor.canVerify) {
    throw smsForbidden('You do not have permission to verify payments.')
  }
  const client = await db()
  const [invoice] = await client
    .select()
    .from(studentInvoices)
    .where(eq(studentInvoices.id, input.invoiceId))
    .limit(1)
  if (!invoice) throw smsFieldError('invoiceId', 'Invoice not found.')
  if (!['issued', 'partially_paid'].includes(invoice.status)) {
    throw smsConflict(
      `Payments can only be recorded for issued or partially paid invoices (current: ${invoice.status}).`,
    )
  }
  const amountKobo = input.amount
  const balanceKobo = invoice.balance
  if (amountKobo > balanceKobo) {
    throw smsFieldError(
      'amount',
      `Amount exceeds the invoice balance of ${koboToNaira(balanceKobo)}.`,
    )
  }

  // Large cash recorded by the bursar stays pending until someone else
  // confirms it, even when "verify now" was ticked.
  const secondPerson = needsSecondPerson(
    input.method,
    options.counterTotalKobo ?? input.amount,
    actor,
  )
  const verified = Boolean(input.verifyImmediately) && !secondPerson
  const paymentId = crypto.randomUUID()
  // The payment is always written pending first. Immediate verification
  // then runs the same transition as a later verify (invoice balance,
  // receipt and ledger journal in one batch); previously this path
  // skipped the journal, so the ledger missed those payments.
  await runDocNumberBatch(client, 'PAY', (reference) => {
    const paymentInsert = client.insert(payments)
    const paymentStatement = paymentInsert.values({
      id: paymentId,
      paymentReference: reference,
      invoiceId: input.invoiceId,
      studentId: invoice.studentId,
      amount: input.amount,
      method: input.method,
      status: 'pending',
      providerReference: input.providerReference ?? null,
      notes: input.notes ?? null,
      paidAt: input.paidAt ? new Date(input.paidAt).toISOString() : new Date().toISOString(),
      recordedById: actor.userId,
      needsSecondPerson: secondPerson,
    })
    return [paymentStatement]
  })
  if (verified) {
    await applyPaymentVerification(paymentId, { verifiedById: actor.userId })
  }
  return getPayment(paymentId, actor)
}

// System actor used for gateway-triggered writes (Phase 15): there is
// no staff user behind a Paystack webhook, so verifiedById stays null
// and read-back uses an internal full-access actor.
const SYSTEM_ACTOR: FinanceActor = {
  userId: '',
  isAdmin: true,
  isStaff: true,
  canVerify: true,
  canApproveRefunds: true,
  canApproveFees: true,
  parentId: null,
  childIds: [],
}

interface ApplyVerificationOptions {
  providerReference?: string | null
  notes?: string | null
  verifiedById: string | null
  webhookPayload?: string | null
}

// Shared pending → verified transition: updates the payment, applies
// the amount to the invoice and inserts the receipt, atomically.
// Permission/actor checks belong to the callers.
async function applyPaymentVerification(
  id: string,
  opts: ApplyVerificationOptions,
): Promise<PaymentDetail> {
  const client = await db()

  const [payment] = await client
    .select()
    .from(payments)
    .where(eq(payments.id, id))
    .limit(1)
  if (!payment) throw smsNotFound('Payment not found.')
  if (payment.status === 'verified') {
    throw smsConflict('Payment is already verified.')
  }
  if (payment.status !== 'pending') {
    throw smsConflict(
      `Only pending payments can be verified (current: ${payment.status}).`,
    )
  }
  const [invoice] = await client
    .select()
    .from(studentInvoices)
    .where(eq(studentInvoices.id, payment.invoiceId))
    .limit(1)
  if (!invoice) throw smsNotFound('Invoice not found.')
  if (invoice.status === 'void') {
    throw smsConflict('Cannot verify a payment against a void invoice.')
  }
  const amountKobo = payment.amount
  const amountPaidKobo = invoice.amountPaid + amountKobo
  const newBalanceKobo = invoice.total - amountPaidKobo
  if (newBalanceKobo < 0) {
    throw smsConflict(
      'Verifying this payment would overpay the invoice.',
    )
  }

  // Receipt number is allocated before the batch; all three writes run
  // atomically together.
  const receipt = await receiptInsert(client, id, opts.verifiedById)
  const now = new Date().toISOString()
  // Cash/bank in, receivable down — posted with the verification in the
  // same batch so the ledger can never disagree with the payment row.
  const { statements: journal } = journalStatements(client, {
    idempotencyKey: `payment:${id}:verified`,
    sourceType: 'payment',
    sourceId: id,
    memo: `Payment ${payment.paymentReference} verified`,
    postedById: opts.verifiedById,
    postedAt: now,
    lines: paymentJournal(
      amountKobo,
      payment.method,
      `Payment ${payment.paymentReference}`,
    ),
  })
  const statements: D1BatchItem[] = [
    client
      .update(payments)
      .set({
        status: 'verified',
        providerReference:
          opts.providerReference !== undefined
            ? opts.providerReference
            : payment.providerReference,
        notes: opts.notes !== undefined ? opts.notes : payment.notes,
        webhookPayload:
          opts.webhookPayload !== undefined
            ? opts.webhookPayload
            : payment.webhookPayload,
        // Gateway payments are created with paidAt null (Phase 15);
        // manual payments carry paidAt from recording time.
        paidAt: payment.paidAt ?? now,
        verifiedAt: now,
        verifiedById: opts.verifiedById,
        updatedAt: now,
      })
      .where(eq(payments.id, id)),
    client
      .update(studentInvoices)
      .set({
        amountPaid: amountPaidKobo,
        balance: newBalanceKobo,
        status: invoicePaymentStatus(newBalanceKobo, amountPaidKobo),
        updatedAt: now,
      })
      .where(eq(studentInvoices.id, invoice.id)),
    ...journal,
  ]
  if (receipt) statements.push(receipt.statement)
  await runBatch(client, statements)
  // Keep any instalment plan in sync with the newly paid amount.
  await reconcileInvoiceInstalments(client, invoice.id)
  return getPayment(id, SYSTEM_ACTOR)
}

export async function verifyPayment(
  id: string,
  input: PaymentVerify,
  actor: FinanceActor,
): Promise<PaymentDetail> {
  assertStaff(actor)
  if (!actor.canVerify) throw smsForbidden()
  const client = await db()
  const [payment] = await client
    .select({
      recordedById: payments.recordedById,
      needsSecondPerson: payments.needsSecondPerson,
    })
    .from(payments)
    .where(eq(payments.id, id))
    .limit(1)
  if (
    payment?.needsSecondPerson &&
    payment.recordedById === actor.userId &&
    !actor.canApproveRefunds
  ) {
    throw smsForbidden(
      'You recorded this cash payment, so someone else must confirm it.',
    )
  }
  return applyPaymentVerification(id, {
    providerReference: input.providerReference,
    notes: input.notes,
    verifiedById: actor.userId,
  })
}

/**
 * Gateway-triggered verification (Phase 15). No staff actor exists for
 * webhook/callback verification; the caller (paystack service) is
 * responsible for authenticating the event BEFORE calling this.
 */
export async function verifyGatewayPayment(
  id: string,
  opts: { notes?: string | null; webhookPayload?: string | null } = {},
): Promise<PaymentDetail> {
  return applyPaymentVerification(id, {
    notes: opts.notes,
    webhookPayload: opts.webhookPayload,
    verifiedById: null,
  })
}

/**
 * Records a pending online-gateway payment (Phase 15). The payable
 * checks mirror recordPayment; the row becomes visible to parents only
 * after verification (parents never see pending payments).
 */
export async function createGatewayPendingPayment(input: {
  invoiceId: string
  amount: number
  providerReference: string
  idempotencyKey: string
  notes?: string | null
}): Promise<{ paymentId: string; paymentReference: string }> {
  const client = await db()
  const [invoice] = await client
    .select()
    .from(studentInvoices)
    .where(eq(studentInvoices.id, input.invoiceId))
    .limit(1)
  if (!invoice) throw smsFieldError('invoiceId', 'Invoice not found.')
  if (!['issued', 'partially_paid'].includes(invoice.status)) {
    throw smsConflict(
      `Payments can only be recorded for issued or partially paid invoices (current: ${invoice.status}).`,
    )
  }
  if (input.amount > invoice.balance) {
    throw smsFieldError(
      'amount',
      `Amount exceeds the invoice balance of ${koboToNaira(invoice.balance)}.`,
    )
  }

  const paymentId = crypto.randomUUID()
  let paymentReference = ''
  await runDocNumberBatch(client, 'PAY', (reference) => {
    paymentReference = reference
    const paymentInsert = client.insert(payments)
    return [
      paymentInsert.values({
        id: paymentId,
        paymentReference: reference,
        invoiceId: input.invoiceId,
        studentId: invoice.studentId,
        amount: input.amount,
        method: 'online_gateway',
        status: 'pending',
        providerReference: input.providerReference,
        idempotencyKey: input.idempotencyKey,
        notes: input.notes ?? null,
        paidAt: null,
      }),
    ]
  })
  return { paymentId, paymentReference }
}

/**
 * Writes a refund: the payment becomes `refunded` and the invoice
 * balance is restored, atomically. Re-reads both rows so approval
 * decisions are applied against current state.
 */
async function applyRefund(
  id: string,
  notes: string | null | undefined,
): Promise<PaymentDetail> {
  const client = await db()
  const [payment] = await client
    .select()
    .from(payments)
    .where(eq(payments.id, id))
    .limit(1)
  if (!payment) throw smsNotFound('Payment not found.')
  if (payment.status === 'refunded') {
    throw smsConflict('Payment is already refunded.')
  }
  if (payment.status !== 'verified') {
    throw smsConflict(
      `Only verified payments can be refunded (current: ${payment.status}).`,
    )
  }
  const [invoice] = await client
    .select()
    .from(studentInvoices)
    .where(eq(studentInvoices.id, payment.invoiceId))
    .limit(1)
  if (!invoice) throw smsNotFound('Invoice not found.')

  const amountKobo = payment.amount
  const amountPaidKobo = invoice.amountPaid - amountKobo
  const newBalanceKobo = invoice.total - amountPaidKobo
  const nextStatus =
    invoice.status === 'void'
      ? 'void'
      : invoicePaymentStatus(newBalanceKobo, amountPaidKobo)

  const refundNote = notes?.trim()
  const now = new Date().toISOString()
  const { statements: journal } = journalStatements(client, {
    idempotencyKey: `legacy-refund:${id}`,
    sourceType: 'refund',
    sourceId: id,
    memo: `Refund ${payment.paymentReference}`,
    postedAt: now,
    lines: refundJournal(
      amountKobo,
      payment.method,
      `Refund ${payment.paymentReference}`,
    ),
  })
  await runBatch(client, [
    client
      .update(payments)
      .set({
        status: 'refunded',
        refundedAt: now,
        notes: refundNote
          ? `Refunded: ${refundNote}`
          : sql`coalesce(${payments.notes}, '') || 'Refunded.'`,
        updatedAt: now,
      })
      .where(eq(payments.id, id)),
    client
      .update(studentInvoices)
      .set({
        amountPaid: Math.max(0, amountPaidKobo),
        balance: Math.max(0, newBalanceKobo),
        status: nextStatus,
        updatedAt: now,
      })
      .where(eq(studentInvoices.id, invoice.id)),
    ...journal,
  ])
  // Re-allocate the remaining payments across the instalment plan.
  await reconcileInvoiceInstalments(client, invoice.id)
  return getPayment(id, SYSTEM_ACTOR)
}

function refundReason(input: PaymentRefund): string {
  return (input.reason ?? input.notes ?? '').trim() || 'Refund requested.'
}

async function insertApprovalRequest(input: {
  type: 'payment_refund' | 'invoice_adjustment' | 'invoice_void'
  paymentId?: string | null
  invoiceId?: string | null
  amount: number
  reason: string
  requestedById: string
}): Promise<FinanceApprovalRequest> {
  const client = await db()
  const now = new Date().toISOString()
  const row = {
    id: crypto.randomUUID(),
    type: input.type,
    status: 'pending' as const,
    paymentId: input.paymentId ?? null,
    invoiceId: input.invoiceId ?? null,
    amount: input.amount,
    reason: input.reason,
    requestedById: input.requestedById,
    requestedAt: now,
    decidedById: null,
    decidedAt: null,
    decisionNotes: null,
    appliedAt: null,
    createdAt: now,
    updatedAt: now,
  }
  await client.insert(financeApprovalRequests).values(row)
  return toJsonModel<FinanceApprovalRequest>(row)
}

export async function refundPayment(
  id: string,
  input: PaymentRefund,
  actor: FinanceActor,
): Promise<PaymentRefundResult> {
  assertStaff(actor)
  const client = await db()

  const [payment] = await client
    .select()
    .from(payments)
    .where(eq(payments.id, id))
    .limit(1)
  if (!payment) throw smsNotFound('Payment not found.')
  if (payment.status === 'refunded') {
    throw smsConflict('Payment is already refunded.')
  }
  if (payment.status !== 'verified') {
    throw smsConflict(
      `Only verified payments can be refunded (current: ${payment.status}).`,
    )
  }

  // Large refunds from a maker (no approval permission) are queued for
  // a second person instead of being applied immediately.
  if (requiresDualApproval(payment.amount) && !actor.canApproveRefunds) {
    const [pending] = await client
      .select({ id: financeApprovalRequests.id })
      .from(financeApprovalRequests)
      .where(
        and(
          eq(financeApprovalRequests.type, 'payment_refund'),
          eq(financeApprovalRequests.paymentId, id),
          eq(financeApprovalRequests.status, 'pending'),
        ),
      )
      .limit(1)
    if (pending) {
      throw smsConflict(
        'A refund approval request is already pending for this payment.',
      )
    }
    const request = await insertApprovalRequest({
      type: 'payment_refund',
      paymentId: id,
      invoiceId: payment.invoiceId,
      amount: payment.amount,
      reason: refundReason(input),
      requestedById: actor.userId,
    })
    return { requiresApproval: true, request }
  }

  const paymentDetail = await applyRefund(id, input.notes)
  return { requiresApproval: false, payment: paymentDetail }
}

/** Applies a write-off / correction to an invoice (kobo arithmetic). */
async function applyInvoiceAdjustment(
  invoiceId: string,
  amountKobo: number,
  idempotencyKey: string = `invoice-adjustment:${invoiceId}:${crypto.randomUUID()}`,
): Promise<void> {
  const client = await db()
  const [invoice] = await client
    .select()
    .from(studentInvoices)
    .where(eq(studentInvoices.id, invoiceId))
    .limit(1)
  if (!invoice) throw smsNotFound('Invoice not found.')
  const next = computeInvoiceWriteOff(invoice, amountKobo)
  const now = new Date().toISOString()
  const { statements: journal } = journalStatements(client, {
    idempotencyKey,
    sourceType: 'invoice_adjustment',
    sourceId: invoiceId,
    memo: `Adjustment on invoice ${invoice.invoiceNumber}`,
    postedAt: now,
    lines: invoiceAdjustmentJournal(
      amountKobo,
      `Adjustment on invoice ${invoice.invoiceNumber}`,
    ),
  })
  await runBatch(client, [
    client
      .update(studentInvoices)
      .set({
        discount: next.discount,
        total: next.total,
        balance: next.balance,
        status: next.status,
        updatedAt: now,
      })
      .where(eq(studentInvoices.id, invoiceId)),
    ...journal,
  ])
}

export async function requestInvoiceAdjustment(
  invoiceId: string,
  input: InvoiceAdjustmentCreate,
  actor: FinanceActor,
): Promise<InvoiceAdjustmentResult> {
  assertStaff(actor)
  const client = await db()
  const [invoice] = await client
    .select()
    .from(studentInvoices)
    .where(eq(studentInvoices.id, invoiceId))
    .limit(1)
  if (!invoice) throw smsNotFound('Invoice not found.')
  if (invoice.status === 'draft' || invoice.status === 'void') {
    throw smsConflict(
      `Adjustments require an issued invoice (current: ${invoice.status}).`,
    )
  }
  // Validate immediately so the maker gets feedback before submission.
  computeInvoiceWriteOff(invoice, input.amount)

  if (requiresDualApproval(input.amount) && !actor.canApproveRefunds) {
    const [pending] = await client
      .select({ id: financeApprovalRequests.id })
      .from(financeApprovalRequests)
      .where(
        and(
          eq(financeApprovalRequests.type, 'invoice_adjustment'),
          eq(financeApprovalRequests.invoiceId, invoiceId),
          eq(financeApprovalRequests.status, 'pending'),
        ),
      )
      .limit(1)
    if (pending) {
      throw smsConflict(
        'An adjustment approval request is already pending for this invoice.',
      )
    }
    const request = await insertApprovalRequest({
      type: 'invoice_adjustment',
      invoiceId,
      paymentId: null,
      amount: input.amount,
      reason: input.reason,
      requestedById: actor.userId,
    })
    return { requiresApproval: true, request }
  }

  await applyInvoiceAdjustment(invoiceId, input.amount)
  return {
    requiresApproval: false,
    invoice: await getInvoice(invoiceId, actor),
  }
}

// ---------------------------------------------------------------------------
// Maker-checker approvals (§5.4 / §19.5)
// ---------------------------------------------------------------------------

export async function listFinanceApprovalRequests(
  query: FinanceApprovalRequestQuery,
  actor: FinanceActor,
): Promise<{ data: FinanceApprovalRequest[]; total: number }> {
  assertStaff(actor)
  const client = await db()
  const where: SQL[] = []
  if (query.type) where.push(eq(financeApprovalRequests.type, query.type))
  if (query.status) {
    where.push(eq(financeApprovalRequests.status, query.status))
  }
  if (query.paymentId) {
    where.push(eq(financeApprovalRequests.paymentId, query.paymentId))
  }
  if (query.invoiceId) {
    where.push(eq(financeApprovalRequests.invoiceId, query.invoiceId))
  }
  const filter = all(where)
  const [countRow] = await client
    .select({
      n: sql<number>`cast(count(*) as integer)`,
    })
    .from(financeApprovalRequests)
    .where(filter)
  const rows = await client
    .select()
    .from(financeApprovalRequests)
    .where(filter)
    .orderBy(desc(financeApprovalRequests.requestedAt))
    .limit(500)
  const offset = (query.page - 1) * query.perPage
  return {
    data: rows
      .slice(offset, offset + query.perPage)
      .map((r) => toJsonModel<FinanceApprovalRequest>(r)),
    total: countRow?.n ?? 0,
  }
}

export async function getFinanceApprovalRequest(
  id: string,
  actor: FinanceActor,
): Promise<FinanceApprovalRequest> {
  assertStaff(actor)
  const client = await db()
  const [row] = await client
    .select()
    .from(financeApprovalRequests)
    .where(eq(financeApprovalRequests.id, id))
    .limit(1)
  if (!row) throw smsNotFound('Approval request not found.')
  return toJsonModel<FinanceApprovalRequest>(row)
}

/**
 * Second-person approval. The approver must hold `payments.approve`
 * and must not be the person who raised the request (§19.5).
 */
export async function approveFinanceRequest(
  id: string,
  input: FinanceApprovalApprove,
  actor: FinanceActor,
): Promise<FinanceApprovalRequest> {
  assertStaff(actor)
  if (!actor.canApproveRefunds) throw smsForbidden()
  const client = await db()
  const [request] = await client
    .select()
    .from(financeApprovalRequests)
    .where(eq(financeApprovalRequests.id, id))
    .limit(1)
  if (!request) throw smsNotFound('Approval request not found.')
  if (request.status !== 'pending') {
    throw smsConflict(
      `Only pending requests can be approved (current: ${request.status}).`,
    )
  }
  if (request.requestedById === actor.userId) {
    throw smsForbidden(
      'A finance approval request must be approved by a second person.',
    )
  }

  if (request.type === 'payment_refund') {
    if (!request.paymentId) {
      throw smsConflict('This refund request has no payment attached.')
    }
    await applyRefund(request.paymentId, input.notes ?? null)
  } else if (request.type === 'invoice_void') {
    if (!request.invoiceId) {
      throw smsConflict('This void request has no invoice attached.')
    }
    // Re-checked now: a payment since the request blocks the void.
    const invoice = await loadVoidableInvoice(client, request.invoiceId)
    await applyInvoiceVoid(client, invoice, actor.userId)
  } else {
    if (!request.invoiceId) {
      throw smsConflict('This adjustment request has no invoice attached.')
    }
    await applyInvoiceAdjustment(
      request.invoiceId,
      request.amount,
      `invoice-adjustment:${request.id}`,
    )
  }

  const now = new Date().toISOString()
  await client
    .update(financeApprovalRequests)
    .set({
      status: 'approved',
      decidedById: actor.userId,
      decidedAt: now,
      decisionNotes: input.notes ?? null,
      appliedAt: now,
      updatedAt: now,
    })
    .where(eq(financeApprovalRequests.id, id))
  return getFinanceApprovalRequest(id, actor)
}

export async function rejectFinanceRequest(
  id: string,
  input: FinanceApprovalReject,
  actor: FinanceActor,
): Promise<FinanceApprovalRequest> {
  assertStaff(actor)
  if (!actor.canApproveRefunds) throw smsForbidden()
  const client = await db()
  const [request] = await client
    .select()
    .from(financeApprovalRequests)
    .where(eq(financeApprovalRequests.id, id))
    .limit(1)
  if (!request) throw smsNotFound('Approval request not found.')
  if (request.status !== 'pending') {
    throw smsConflict(
      `Only pending requests can be rejected (current: ${request.status}).`,
    )
  }
  if (request.requestedById === actor.userId) {
    throw smsForbidden(
      'A finance approval request must be decided by a second person.',
    )
  }
  const now = new Date().toISOString()
  await client
    .update(financeApprovalRequests)
    .set({
      status: 'rejected',
      decidedById: actor.userId,
      decidedAt: now,
      decisionNotes: input.reason,
      updatedAt: now,
    })
    .where(eq(financeApprovalRequests.id, id))
  return getFinanceApprovalRequest(id, actor)
}

// ---------------------------------------------------------------------------
// Reports
// ---------------------------------------------------------------------------

export async function listOutstanding(
  query: OutstandingQuery,
  actor: FinanceActor,
): Promise<{ data: OutstandingRow[]; total: number }> {
  if (!actor.isStaff && !query.studentId) {
    throw smsForbidden()
  }
  const client = await db()
  const where: SQL[] = [
    inArray(studentInvoices.status, OUTSTANDING_STATUSES),
    sql`${studentInvoices.balance} > 0`,
  ]
  if (query.sessionId) {
    where.push(eq(studentInvoices.sessionId, query.sessionId))
  }
  if (query.termId) where.push(eq(studentInvoices.termId, query.termId))
  if (query.studentId) {
    if (!actor.isStaff && !actor.childIds.includes(query.studentId)) {
      throw smsForbidden()
    }
    where.push(eq(studentInvoices.studentId, query.studentId))
  } else if (!actor.isStaff) {
    where.push(inArray(studentInvoices.studentId, actor.childIds))
  }
  if (query.classId) {
    const classStudentIds = client
      .select({ id: studentEnrollments.studentId })
      .from(studentEnrollments)
      .where(
        and(
          eq(studentEnrollments.classId, query.classId),
          eq(studentEnrollments.sessionId, studentInvoices.sessionId),
          eq(studentEnrollments.status, 'active'),
        ),
      )
    where.push(inArray(studentInvoices.studentId, classStudentIds))
  }
  if (query.overdueOnly === 'true') {
    where.push(
      sql`${studentInvoices.dueDate} is not null and ${studentInvoices.dueDate} < current_date`,
    )
  }

  const filter = all(where)
  const countRows = await client
    .select({ n: sql<number>`cast(count(distinct ${studentInvoices.id}) as integer)` })
    .from(studentInvoices)
    .where(filter)
  const total = countRows[0]?.n ?? 0

  const rows = await invoiceJoinedQuery(client, filter)
  const seen = new Map<string, OutstandingRow>()
  for (const r of rows) {
    const mapped = mapInvoiceRow(r)
    if (!mapped.overdue && query.overdueOnly === 'true') continue
    if (!seen.has(mapped.id)) {
      seen.set(mapped.id, {
        id: mapped.id,
        invoiceNumber: mapped.invoiceNumber,
        studentId: mapped.studentId,
        studentName: mapped.studentName,
        admissionNumber: mapped.admissionNumber,
        className: mapped.className,
        sessionName: mapped.sessionName,
        termName: mapped.termName,
        issueDate: mapped.issueDate,
        dueDate: mapped.dueDate,
        total: mapped.total,
        amountPaid: mapped.amountPaid,
        balance: mapped.balance,
        status: mapped.status,
        overdue: mapped.overdue,
      })
    }
  }
  const items = [...seen.values()].sort((a, b) => {
    const da = a.dueDate ?? '9999-12-31'
    const db = b.dueDate ?? '9999-12-31'
    if (da !== db) return da < db ? -1 : 1
    return a.invoiceNumber < b.invoiceNumber ? -1 : 1
  })
  const offset = (query.page - 1) * query.perPage
  return { data: items.slice(offset, offset + query.perPage), total }
}

export async function financeSummary(
  query: FinanceSummaryQuery,
  actor: FinanceActor,
): Promise<FinanceSummary> {
  assertStaff(actor)
  const client = await db()

  const invoiceWhere: SQL[] = []
  if (query.sessionId) {
    invoiceWhere.push(eq(studentInvoices.sessionId, query.sessionId))
  }
  if (query.termId) invoiceWhere.push(eq(studentInvoices.termId, query.termId))
  invoiceWhere.push(inArray(studentInvoices.status, [
    'issued',
    'partially_paid',
    'paid',
  ]))

  const [totals] = await client
    .select({
      invoiced: sql<number>`cast(coalesce(sum(${studentInvoices.total}), 0) as integer)`,
      collected: sql<number>`cast(coalesce(sum(${studentInvoices.amountPaid}), 0) as integer)`,
      outstanding: sql<number>`cast(coalesce(sum(${studentInvoices.balance}), 0) as integer)`,
    })
    .from(studentInvoices)
    .where(all(invoiceWhere))

  const statusWhere: SQL[] = []
  if (query.sessionId) {
    statusWhere.push(eq(studentInvoices.sessionId, query.sessionId))
  }
  if (query.termId) {
    statusWhere.push(eq(studentInvoices.termId, query.termId))
  }
  const statusRows = await client
    .select({
      status: studentInvoices.status,
      n: sql<number>`cast(count(*) as integer)`,
    })
    .from(studentInvoices)
    .where(all(statusWhere))
    .groupBy(studentInvoices.status)

  const invoicesByStatus = {
    draft: 0,
    issued: 0,
    partially_paid: 0,
    paid: 0,
    overdue: 0,
    void: 0,
  } as Record<InvoiceStatus, number>
  for (const r of statusRows) {
    invoicesByStatus[r.status] = r.n
  }

  // Payments aggregate within scope via the parent invoice.
  const paymentWhere: SQL[] = [eq(payments.status, 'verified')]
  if (query.sessionId) {
    paymentWhere.push(eq(studentInvoices.sessionId, query.sessionId))
  }
  if (query.termId) paymentWhere.push(eq(studentInvoices.termId, query.termId))
  const methodRows = await client
    .select({
      method: payments.method,
      n: sql<number>`cast(count(*) as integer)`,
      total: sql<number>`cast(coalesce(sum(${payments.amount}), 0) as integer)`,
    })
    .from(payments)
    .innerJoin(studentInvoices, eq(payments.invoiceId, studentInvoices.id))
    .where(all(paymentWhere))
    .groupBy(payments.method)

  const methods: PaymentMethod[] = [
    'cash',
    'bank_transfer',
    'card',
    'online_gateway',
    'cheque',
    'other',
  ]
  const paymentsByMethod = methods.map((method) => {
    const row = methodRows.find((r) => r.method === method)
    return { method, count: row?.n ?? 0, total: row?.total ?? 0 }
  })

  const refundWhere: SQL[] = [eq(payments.status, 'refunded')]
  if (query.sessionId) {
    refundWhere.push(eq(studentInvoices.sessionId, query.sessionId))
  }
  if (query.termId) refundWhere.push(eq(studentInvoices.termId, query.termId))
  const [refunds] = await client
    .select({
      refunded: sql<number>`cast(coalesce(sum(${payments.amount}), 0) as integer)`,
    })
    .from(payments)
    .innerJoin(studentInvoices, eq(payments.invoiceId, studentInvoices.id))
    .where(all(refundWhere))

  return {
    sessionId: query.sessionId ?? null,
    termId: query.termId ?? null,
    totalInvoiced: totals?.invoiced ?? 0,
    totalCollected: totals?.collected ?? 0,
    totalRefunded: refunds?.refunded ?? 0,
    totalOutstanding: totals?.outstanding ?? 0,
    invoicesByStatus,
    paymentsByMethod,
  }
}

// ---------------------------------------------------------------------------
// Scholarships & student discounts (requirements §5.4 / §16.1)
// ---------------------------------------------------------------------------

/** Active discount grants for a student in a session (invoice-time input). */
async function getActiveDiscountGrants(
  client: SmsDb,
  studentId: string,
  sessionId: string,
): Promise<DiscountGrant[]> {
  const rows = await client
    .select({
      id: studentDiscounts.id,
      name: studentDiscounts.name,
      type: studentDiscounts.type,
      amountKobo: studentDiscounts.amountKobo,
      percentBasisPoints: studentDiscounts.percentBasisPoints,
    })
    .from(studentDiscounts)
    .where(
      and(
        eq(studentDiscounts.studentId, studentId),
        eq(studentDiscounts.sessionId, sessionId),
        eq(studentDiscounts.isActive, true),
      ),
    )
    .orderBy(asc(studentDiscounts.createdAt))
  return toJsonList<DiscountGrant>(rows)
}

/**
 * Counts other students who (a) share at least one parent with
 * `studentId` and (b) are actively enrolled in `sessionId`. Drives the
 * automatic sibling discount at invoice time.
 */
async function countSiblingsInSession(
  client: SmsDb,
  studentId: string,
  sessionId: string,
): Promise<number> {
  // Siblings: other pupils who share a guardian or a family with this
  // pupil and are actively enrolled in the session. (Earlier this
  // compared pupil ids with parent ids, so it never found anyone.)
  const parentIds = client
    .select({ parentId: studentParents.parentId })
    .from(studentParents)
    .where(eq(studentParents.studentId, studentId))
  const viaGuardian = client
    .select({ studentId: studentParents.studentId })
    .from(studentParents)
    .where(inArray(studentParents.parentId, parentIds))
  const [me] = await client
    .select({ familyId: students.familyId })
    .from(students)
    .where(eq(students.id, studentId))
    .limit(1)
  const related = me?.familyId
    ? or(
        inArray(studentEnrollments.studentId, viaGuardian),
        inArray(
          studentEnrollments.studentId,
          client
            .select({ id: students.id })
            .from(students)
            .where(and(eq(students.familyId, me.familyId), isNull(students.deletedAt))),
        ),
      )
    : inArray(studentEnrollments.studentId, viaGuardian)
  const rows = await client
    .select({ studentId: studentEnrollments.studentId })
    .from(studentEnrollments)
    .where(
      and(
        eq(studentEnrollments.sessionId, sessionId),
        eq(studentEnrollments.status, 'active'),
        ne(studentEnrollments.studentId, studentId),
        related,
      ),
    )
  return new Set(rows.map((r) => r.studentId)).size
}

/**
 * Sum of outstanding balances (issued / partially_paid, balance > 0) for
 * a student in a session. Used by the report-card hold policy. Exposed
 * so the exams service can call it without importing finance internals.
 */
export async function studentSessionOutstandingKobo(
  client: SmsDb,
  studentId: string,
  sessionId: string,
): Promise<number> {
  const [row] = await client
    .select({
      total: sql<number>`cast(coalesce(sum(${studentInvoices.balance}), 0) as integer)`,
    })
    .from(studentInvoices)
    .where(
      and(
        eq(studentInvoices.studentId, studentId),
        eq(studentInvoices.sessionId, sessionId),
        inArray(studentInvoices.status, OUTSTANDING_STATUSES),
        sql`${studentInvoices.balance} > 0`,
      ),
    )
  return row?.total ?? 0
}

export async function createStudentDiscount(
  input: StudentDiscountCreate,
  actor: FinanceActor,
): Promise<StudentDiscount> {
  assertStaff(actor)
  const client = await db()
  const now = new Date().toISOString()
  const discountId = crypto.randomUUID()
  // Owner sign-off is required for large or high-percentage discounts
  // (§5.4); the discount is stored inactive until that approval lands.
  const needsApproval =
    !actor.canApproveFees &&
    discountRequiresApproval({
      amountKobo: input.amountKobo ?? null,
      percentBasisPoints: input.percentBasisPoints ?? null,
      thresholdKobo: DUAL_APPROVAL_THRESHOLD_KOBO,
    })
  const approval = needsApproval
    ? await createApprovalRequest(
        {
          resourceType: 'student_discount',
          resourceId: discountId,
          requestKind: 'discount_approval',
          payload: {
            discountId,
            studentId: input.studentId,
            amountKobo: input.amountKobo ?? null,
            percentBasisPoints: input.percentBasisPoints ?? null,
          },
          approverRoleSlugs: ['owner'],
        },
        actor.userId,
      )
    : null
  const row = {
    id: discountId,
    studentId: input.studentId,
    sessionId: input.sessionId,
    type: input.type,
    name: input.name,
    amountKobo: input.amountKobo ?? null,
    percentBasisPoints: input.percentBasisPoints ?? null,
    isActive: needsApproval ? false : input.isActive,
    reason: input.reason && input.reason !== '' ? input.reason : null,
    approvedById: needsApproval ? null : actor.userId,
    approvalRequestId: approval?.id ?? null,
    createdById: actor.userId,
    createdAt: now,
    updatedAt: now,
  }
  await client.insert(studentDiscounts).values(row)
  return getStudentDiscount(row.id, actor)
}

export async function updateStudentDiscount(
  id: string,
  input: StudentDiscountUpdate,
  actor: FinanceActor,
): Promise<StudentDiscount> {
  assertStaff(actor)
  const client = await db()
  const [existing] = await client
    .select({ id: studentDiscounts.id })
    .from(studentDiscounts)
    .where(eq(studentDiscounts.id, id))
    .limit(1)
  if (!existing) throw smsNotFound('Discount not found.')
  const patch: Record<string, unknown> = { updatedAt: new Date().toISOString() }
  if (input.name !== undefined) patch.name = input.name
  if (input.amountKobo !== undefined) {
    patch.amountKobo = input.amountKobo
    patch.percentBasisPoints = null
  }
  if (input.percentBasisPoints !== undefined) {
    patch.percentBasisPoints = input.percentBasisPoints
    patch.amountKobo = null
  }
  if (input.isActive !== undefined) patch.isActive = input.isActive
  if (input.reason !== undefined) {
    patch.reason = input.reason === '' ? null : input.reason
  }
  await client.update(studentDiscounts).set(patch).where(eq(studentDiscounts.id, id))
  return getStudentDiscount(id, actor)
}

export async function deleteStudentDiscount(
  id: string,
  actor: FinanceActor,
): Promise<void> {
  assertStaff(actor)
  const client = await db()
  await client.delete(studentDiscounts).where(eq(studentDiscounts.id, id))
}

export async function getStudentDiscount(
  id: string,
  actor: FinanceActor,
): Promise<StudentDiscount> {
  assertStaff(actor)
  const client = await db()
  const [row] = await client
    .select()
    .from(studentDiscounts)
    .where(eq(studentDiscounts.id, id))
    .limit(1)
  if (!row) throw smsNotFound('Discount not found.')
  return toJsonModel<StudentDiscount>(row)
}

export async function listStudentDiscounts(
  query: StudentDiscountListQuery,
  actor: FinanceActor,
): Promise<{ data: StudentDiscountWithStudent[]; total: number }> {
  assertStaff(actor)
  const client = await db()
  const where: SQL[] = []
  if (query.studentId) where.push(eq(studentDiscounts.studentId, query.studentId))
  if (query.sessionId) where.push(eq(studentDiscounts.sessionId, query.sessionId))
  if (query.type) where.push(eq(studentDiscounts.type, query.type))
  if (query.isActive) {
    where.push(eq(studentDiscounts.isActive, query.isActive === 'true'))
  }
  const filter = all(where)
  const [countRow] = await client
    .select({ n: sql<number>`cast(count(*) as integer)` })
    .from(studentDiscounts)
    .where(filter)
  const rows = await client
    .select({
      discount: studentDiscounts,
      studentName: sql<string>`${students.firstName} || ' ' || ${students.lastName}`,
      admissionNumber: students.admissionNumber,
      sessionName: academicSessions.name,
    })
    .from(studentDiscounts)
    .innerJoin(students, eq(studentDiscounts.studentId, students.id))
    .innerJoin(
      academicSessions,
      eq(studentDiscounts.sessionId, academicSessions.id),
    )
    .where(filter)
    .orderBy(desc(studentDiscounts.createdAt))
    .limit(500)
  const offset = (query.page - 1) * query.perPage
  return {
    data: rows
      .slice(offset, offset + query.perPage)
      .map((r) => ({
        ...toJsonModel<StudentDiscount>(r.discount),
        studentName: r.studentName,
        admissionNumber: r.admissionNumber,
        sessionName: r.sessionName,
      })),
    total: countRow?.n ?? 0,
  }
}

// ---------------------------------------------------------------------------
// Instalment plans (requirements §5.4 / §19)
// ---------------------------------------------------------------------------

/**
 * Re-allocates an invoice's verified payments across its instalment rows
 * (oldest-first) so each row's `amountPaid`/`status` stays correct after
 * a payment is verified, refunded, or a plan is (re)generated.
 */
export async function reconcileInvoiceInstalments(
  client: SmsDb,
  invoiceId: string,
): Promise<void> {
  const [invoice] = await client
    .select({ amountPaid: studentInvoices.amountPaid })
    .from(studentInvoices)
    .where(eq(studentInvoices.id, invoiceId))
    .limit(1)
  if (!invoice) return
  const rows = await client
    .select()
    .from(invoiceInstalments)
    .where(eq(invoiceInstalments.invoiceId, invoiceId))
  if (rows.length === 0) return
  const allocated = allocatePaymentToInstalments(rows, invoice.amountPaid)
  const now = new Date().toISOString()
  for (const a of allocated) {
    await client
      .update(invoiceInstalments)
      .set({ amountPaid: a.amountPaid, status: a.status, updatedAt: now })
      .where(eq(invoiceInstalments.id, a.id!))
  }
}

export async function generateInvoiceInstalments(
  invoiceId: string,
  input: InstalmentPlanCreate,
  actor: FinanceActor,
): Promise<InvoiceInstalment[]> {
  assertStaff(actor)
  const client = await db()
  const [invoice] = await client
    .select()
    .from(studentInvoices)
    .where(eq(studentInvoices.id, invoiceId))
    .limit(1)
  if (!invoice) throw smsNotFound('Invoice not found.')
  if (invoice.status === 'void' || invoice.status === 'paid') {
    throw smsConflict(
      `Instalments cannot be set on a ${invoice.status} invoice.`,
    )
  }
  if (invoice.amountPaid > 0) {
    throw smsConflict(
      'Instalment plan cannot be changed after payments have been recorded.',
    )
  }
  if (invoice.total <= 0) {
    throw smsConflict(
      'An instalment plan requires a positive invoice total.',
    )
  }

  const planned = splitInstalments({
    totalKobo: invoice.total,
    count: input.count,
    firstDueDate: input.firstDueDate,
    intervalDays: input.intervalDays,
  })
  const now = new Date().toISOString()
  const rows = planned.map((p) => ({
    id: crypto.randomUUID(),
    invoiceId,
    sequence: p.sequence,
    amountKobo: p.amountKobo,
    dueDate: p.dueDate,
    amountPaid: 0,
    status: 'pending' as const,
    createdAt: now,
    updatedAt: now,
  }))

  await runBatch(client, [
    client
      .delete(invoiceInstalments)
      .where(eq(invoiceInstalments.invoiceId, invoiceId)) as unknown as D1BatchItem,
    ...chunkRows(rows, 8).map((chunk) =>
      client.insert(invoiceInstalments).values(chunk) as unknown as D1BatchItem,
    ),
  ])
  await reconcileInvoiceInstalments(client, invoiceId)
  return listInvoiceInstalments(invoiceId, actor)
}

export async function listInvoiceInstalments(
  invoiceId: string,
  actor: FinanceActor,
): Promise<InvoiceInstalment[]> {
  const client = await db()
  const [invoice] = await client
    .select({ studentId: studentInvoices.studentId, status: studentInvoices.status })
    .from(studentInvoices)
    .where(eq(studentInvoices.id, invoiceId))
    .limit(1)
  if (!invoice) throw smsNotFound('Invoice not found.')
  if (
    !actor.isStaff &&
    (!actor.childIds.includes(invoice.studentId) ||
      !PARENT_VISIBLE_INVOICE_STATUSES.includes(invoice.status))
  ) {
    throw smsNotFound('Invoice not found.')
  }
  const rows = await client
    .select()
    .from(invoiceInstalments)
    .where(eq(invoiceInstalments.invoiceId, invoiceId))
    .orderBy(asc(invoiceInstalments.sequence))
  return toJsonList<InvoiceInstalment>(rows)
}
