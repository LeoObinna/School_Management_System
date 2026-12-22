/**
 * Termly billing, one-off charges, family statements and family payments
 * (Phase 3). Builds on the invoice and payment services in ./finance so
 * numbering, discounts, the ledger and receipts all follow one path.
 *
 * - Term billing raises one term-fees invoice per pupil per term (a
 *   partial unique index makes a second run skip pupils already billed).
 * - Unpaid balances stay on their original invoices and are shown on the
 *   family bill as brought forward.
 * - A family payment is split oldest-first across the family's open
 *   invoices, as one payment row per invoice.
 */
import type { H3Event } from 'h3'
import { and, asc, desc, eq, inArray, isNull, ne, sql } from 'drizzle-orm'
import {
  academicSessions,
  classes,
  families,
  feeItems,
  feeStructures,
  invoiceItems,
  parents,
  payments,
  studentEnrollments,
  studentInvoices,
  studentParents,
  students,
  terms,
} from '../../database/schema'
import type {
  ChargeRun,
  FamilyPayment,
  FamilyStatementQuery,
  TermBillingRun,
} from '../../shared/schemas'
import type {
  BillingRunResult,
  BillingRunRow,
  FamilyPaymentAllocation,
  FamilyPaymentResult,
  FamilyStatement,
  FamilyStatementChild,
  FamilyStatementLine,
  InvoiceKind,
} from '../../shared/types'
import {
  AllocationError,
  BILLED_STATUSES,
  OPEN_STATUSES,
  allocateOldestFirst,
  linesTotal,
  termBillLines,
} from '../../shared/utils/billing-policy'
import {
  isUniqueViolation,
  smsConflict,
  smsFieldError,
  smsForbidden,
  smsNotFound,
} from '../utils/http-errors'
import type { SmsDb } from '../utils/pagination'
import {
  createInvoice,
  issueInvoice,
  recordPayment,
  type FinanceActor,
} from './finance'

async function db(): Promise<SmsDb> {
  return (await import('../utils/db')).db
}

/** Hard cap per run so one request stays well inside Worker limits. */
const MAX_PUPILS_PER_RUN = 400

function assertBursar(actor: FinanceActor): void {
  if (!actor.isStaff) throw smsForbidden()
}

async function assertSessionTerm(
  client: SmsDb,
  sessionId: string,
  termId: string | null | undefined,
): Promise<void> {
  const [session] = await client
    .select({ id: academicSessions.id })
    .from(academicSessions)
    .where(eq(academicSessions.id, sessionId))
    .limit(1)
  if (!session) throw smsFieldError('sessionId', 'Academic session not found.')
  if (termId) {
    const [term] = await client
      .select({ id: terms.id })
      .from(terms)
      .where(and(eq(terms.id, termId), eq(terms.sessionId, sessionId)))
      .limit(1)
    if (!term) throw smsFieldError('termId', 'Term not found in this session.')
  }
}

interface Billable {
  studentId: string
  studentName: string
  admissionNumber: string
  classId: string
  className: string | null
}

/** Pupils with an active enrolment in the session, optionally by class. */
async function billablePupils(
  client: SmsDb,
  sessionId: string,
  classIds: readonly string[] | undefined,
  studentIds?: readonly string[],
): Promise<Billable[]> {
  const where = [
    eq(studentEnrollments.sessionId, sessionId),
    eq(studentEnrollments.status, 'active'),
    isNull(students.deletedAt),
  ]
  const byClass = classIds && classIds.length > 0
  const byStudent = studentIds && studentIds.length > 0
  if (byClass && !byStudent) where.push(inArray(studentEnrollments.classId, [...classIds]))
  if (byStudent && !byClass) where.push(inArray(studentEnrollments.studentId, [...studentIds]))
  const rows = await client
    .select({
      studentId: students.id,
      firstName: students.firstName,
      lastName: students.lastName,
      admissionNumber: students.admissionNumber,
      classId: studentEnrollments.classId,
      className: classes.name,
    })
    .from(studentEnrollments)
    .innerJoin(students, eq(studentEnrollments.studentId, students.id))
    .leftJoin(classes, eq(studentEnrollments.classId, classes.id))
    .where(and(...where))
    .orderBy(asc(classes.name), asc(students.lastName), asc(students.firstName))
  const seen = new Set<string>()
  const pupils: Billable[] = []
  for (const row of rows) {
    // Both filters given: a pupil qualifies through either.
    if (byClass && byStudent) {
      if (!classIds!.includes(row.classId) && !studentIds!.includes(row.studentId)) continue
    }
    if (seen.has(row.studentId)) continue
    seen.add(row.studentId)
    pupils.push({
      studentId: row.studentId,
      studentName: `${row.firstName} ${row.lastName}`,
      admissionNumber: row.admissionNumber,
      classId: row.classId,
      className: row.className,
    })
  }
  if (pupils.length > MAX_PUPILS_PER_RUN) {
    throw smsFieldError(
      'classIds',
      `This run covers ${pupils.length} pupils; bill at most ${MAX_PUPILS_PER_RUN} at a time (choose fewer classes).`,
    )
  }
  return pupils
}

function rowFor(pupil: Billable, totalKobo: number, extra: Partial<BillingRunRow> = {}): BillingRunRow {
  return {
    studentId: pupil.studentId,
    studentName: pupil.studentName,
    admissionNumber: pupil.admissionNumber,
    className: pupil.className,
    totalKobo,
    ...extra,
  }
}

function errorMessage(e: unknown): string {
  const err = e as { data?: { data?: { errors?: Record<string, string[]> } }; message?: string }
  const fieldErrors = err?.data?.data?.errors
  const first = fieldErrors ? Object.values(fieldErrors)[0]?.[0] : undefined
  return first ?? err?.message ?? 'Could not create the invoice.'
}

// ---------------------------------------------------------------------------
// Term billing
// ---------------------------------------------------------------------------

/**
 * Bills a term for the chosen classes (or every class). Pupils already
 * holding a live term-fees invoice for the term are skipped, so a run can
 * be repeated safely after adding pupils or fixing a fee structure.
 */
export async function runTermBilling(
  input: TermBillingRun,
  actor: FinanceActor,
  event: H3Event | null,
): Promise<BillingRunResult> {
  assertBursar(actor)
  const client = await db()
  await assertSessionTerm(client, input.sessionId, input.termId)
  const pupils = await billablePupils(client, input.sessionId, input.classIds)

  const structures = await client
    .select({
      id: feeStructures.id,
      classId: feeStructures.classId,
      termId: feeStructures.termId,
      isActive: feeStructures.isActive,
      approvalStatus: feeStructures.approvalStatus,
    })
    .from(feeStructures)
    .where(eq(feeStructures.sessionId, input.sessionId))
  const items = structures.length
    ? await client
        .select({
          id: feeItems.id,
          feeStructureId: feeItems.feeStructureId,
          name: feeItems.name,
          amount: feeItems.amount,
          isOptional: feeItems.isOptional,
        })
        .from(feeItems)
        .where(inArray(feeItems.feeStructureId, structures.map((s) => s.id)))
    : []

  const billed = new Set(
    (
      await client
        .select({ studentId: studentInvoices.studentId })
        .from(studentInvoices)
        .where(
          and(
            eq(studentInvoices.sessionId, input.sessionId),
            eq(studentInvoices.termId, input.termId),
            eq(studentInvoices.kind, 'term_fees'),
            ne(studentInvoices.status, 'void'),
          ),
        )
    ).map((r) => r.studentId),
  )

  const result: BillingRunResult = {
    dryRun: Boolean(input.dryRun),
    created: [],
    skipped: [],
    failed: [],
    totalKobo: 0,
  }
  for (const pupil of pupils) {
    const lines = termBillLines(structures, items, pupil.classId, input.termId)
    const total = linesTotal(lines)
    if (billed.has(pupil.studentId)) {
      result.skipped.push(rowFor(pupil, total, { reason: 'Already billed for this term.' }))
      continue
    }
    if (lines.length === 0) {
      result.skipped.push(
        rowFor(pupil, 0, { reason: 'No approved fee structure for this class and term.' }),
      )
      continue
    }
    if (input.dryRun) {
      result.created.push(rowFor(pupil, total))
      result.totalKobo += total
      continue
    }
    try {
      let invoice = await createInvoice(
        {
          studentId: pupil.studentId,
          sessionId: input.sessionId,
          termId: input.termId,
          issueDate: input.issueDate,
          dueDate: input.dueDate ?? null,
          notes: 'Term fees',
          items: lines,
        },
        actor,
        event,
        { kind: 'term_fees' },
      )
      if (input.issue) invoice = await issueInvoice(invoice.id, actor)
      result.created.push(
        rowFor(pupil, invoice.total, {
          invoiceId: invoice.id,
          invoiceNumber: invoice.invoiceNumber,
        }),
      )
      result.totalKobo += invoice.total
    } catch (e) {
      if (isUniqueViolation(e)) {
        result.skipped.push(rowFor(pupil, total, { reason: 'Already billed for this term.' }))
      } else {
        result.failed.push(rowFor(pupil, total, { reason: errorMessage(e) }))
      }
    }
  }
  return result
}

// ---------------------------------------------------------------------------
// One-off charges and opening balances
// ---------------------------------------------------------------------------

/**
 * Raises a one-off charge (uniform, books, PTA levy, excursion) or an
 * opening balance for the chosen pupils or classes. A pupil who already
 * has a live charge with the same description in the same term is
 * skipped, so a repeated run does not double-charge.
 */
export async function runCharges(
  input: ChargeRun,
  actor: FinanceActor,
  event: H3Event | null,
): Promise<BillingRunResult> {
  assertBursar(actor)
  const client = await db()
  await assertSessionTerm(client, input.sessionId, input.termId ?? null)
  const pupils = await billablePupils(
    client,
    input.sessionId,
    input.classIds,
    input.studentIds,
  )
  const kind: InvoiceKind = input.kind ?? 'charge'
  const quantity = input.quantity ?? 1
  const total = input.unitAmount * quantity

  const termCondition = input.termId
    ? eq(studentInvoices.termId, input.termId)
    : isNull(studentInvoices.termId)
  const already = new Set(
    (
      await client
        .select({ studentId: studentInvoices.studentId })
        .from(studentInvoices)
        .innerJoin(invoiceItems, eq(invoiceItems.invoiceId, studentInvoices.id))
        .where(
          and(
            eq(studentInvoices.sessionId, input.sessionId),
            termCondition,
            eq(studentInvoices.kind, kind),
            ne(studentInvoices.status, 'void'),
            eq(invoiceItems.description, input.description),
          ),
        )
    ).map((r) => r.studentId),
  )

  const result: BillingRunResult = {
    dryRun: Boolean(input.dryRun),
    created: [],
    skipped: [],
    failed: [],
    totalKobo: 0,
  }
  for (const pupil of pupils) {
    if (already.has(pupil.studentId)) {
      result.skipped.push(
        rowFor(pupil, total, { reason: `Already charged “${input.description}” this term.` }),
      )
      continue
    }
    if (input.dryRun) {
      result.created.push(rowFor(pupil, total))
      result.totalKobo += total
      continue
    }
    try {
      let invoice = await createInvoice(
        {
          studentId: pupil.studentId,
          sessionId: input.sessionId,
          termId: input.termId ?? null,
          issueDate: input.issueDate,
          dueDate: input.dueDate ?? null,
          notes: kind === 'opening_balance' ? 'Opening balance brought forward' : input.description,
          items: [{ description: input.description, unitAmount: input.unitAmount, quantity }],
        },
        actor,
        event,
        { kind, applyAutoDiscounts: false },
      )
      if (input.issue) invoice = await issueInvoice(invoice.id, actor)
      result.created.push(
        rowFor(pupil, invoice.total, {
          invoiceId: invoice.id,
          invoiceNumber: invoice.invoiceNumber,
        }),
      )
      result.totalKobo += invoice.total
    } catch (e) {
      result.failed.push(rowFor(pupil, total, { reason: errorMessage(e) }))
    }
  }
  return result
}

// ---------------------------------------------------------------------------
// Family statement (the combined bill)
// ---------------------------------------------------------------------------

async function familyOrThrow(client: SmsDb, familyId: string) {
  const [family] = await client
    .select()
    .from(families)
    .where(and(eq(families.id, familyId), isNull(families.deletedAt)))
    .limit(1)
  if (!family) throw smsNotFound('Family not found.')
  return family
}

/** The term a statement covers: the one asked for, else the current term. */
async function statementTerm(client: SmsDb, query: FamilyStatementQuery) {
  if (query.termId) {
    const [term] = await client
      .select({ id: terms.id, name: terms.name, sessionId: terms.sessionId })
      .from(terms)
      .where(eq(terms.id, query.termId))
      .limit(1)
    if (!term) throw smsFieldError('termId', 'Term not found.')
    return term
  }
  const where = query.sessionId
    ? and(eq(terms.isCurrent, true), eq(terms.sessionId, query.sessionId))
    : eq(terms.isCurrent, true)
  const [current] = await client
    .select({ id: terms.id, name: terms.name, sessionId: terms.sessionId })
    .from(terms)
    .where(where)
    .orderBy(desc(terms.createdAt))
    .limit(1)
  return current ?? null
}

/**
 * Builds the combined bill for a family. `onlyStudentIds` narrows it to
 * the children a guardian may see the finances of.
 */
export async function familyStatement(
  familyId: string,
  query: FamilyStatementQuery,
  onlyStudentIds?: readonly string[],
): Promise<FamilyStatement> {
  const client = await db()
  const family = await familyOrThrow(client, familyId)
  const term = await statementTerm(client, query)
  const [session] = term
    ? await client
        .select({ id: academicSessions.id, name: academicSessions.name })
        .from(academicSessions)
        .where(eq(academicSessions.id, term.sessionId))
        .limit(1)
    : []

  let children = await client
    .select({
      id: students.id,
      firstName: students.firstName,
      lastName: students.lastName,
      admissionNumber: students.admissionNumber,
      className: classes.name,
    })
    .from(students)
    .leftJoin(classes, eq(students.currentClassId, classes.id))
    .where(and(eq(students.familyId, familyId), isNull(students.deletedAt)))
    .orderBy(asc(students.firstName))
  if (onlyStudentIds) {
    children = children.filter((c) => onlyStudentIds.includes(c.id))
  }
  const childIds = children.map((c) => c.id)

  const invoices = childIds.length
    ? await client
        .select({
          id: studentInvoices.id,
          studentId: studentInvoices.studentId,
          invoiceNumber: studentInvoices.invoiceNumber,
          kind: studentInvoices.kind,
          termId: studentInvoices.termId,
          termName: terms.name,
          issueDate: studentInvoices.issueDate,
          dueDate: studentInvoices.dueDate,
          status: studentInvoices.status,
          discount: studentInvoices.discount,
          total: studentInvoices.total,
          amountPaid: studentInvoices.amountPaid,
          balance: studentInvoices.balance,
        })
        .from(studentInvoices)
        .leftJoin(terms, eq(studentInvoices.termId, terms.id))
        .where(
          and(
            inArray(studentInvoices.studentId, childIds),
            inArray(studentInvoices.status, [...BILLED_STATUSES]),
          ),
        )
        .orderBy(asc(studentInvoices.issueDate), asc(studentInvoices.createdAt))
    : []
  const invoiceIds = invoices.map((i) => i.id)
  const lines = invoiceIds.length
    ? await client
        .select({
          invoiceId: invoiceItems.invoiceId,
          description: invoiceItems.description,
          quantity: invoiceItems.quantity,
          unitAmount: invoiceItems.unitAmount,
          lineTotal: invoiceItems.lineTotal,
        })
        .from(invoiceItems)
        .where(inArray(invoiceItems.invoiceId, invoiceIds))
    : []
  const [pending] = invoiceIds.length
    ? await client
        .select({ total: sql<number>`COALESCE(SUM(${payments.amount}), 0)` })
        .from(payments)
        .where(and(inArray(payments.invoiceId, invoiceIds), eq(payments.status, 'pending')))
    : [{ total: 0 }]

  const linesByInvoice = new Map<string, FamilyStatementLine['items']>()
  for (const line of lines) {
    const list = linesByInvoice.get(line.invoiceId) ?? []
    list.push({
      description: line.description,
      quantity: line.quantity,
      unitAmount: line.unitAmount,
      lineTotal: line.lineTotal,
    })
    linesByInvoice.set(line.invoiceId, list)
  }

  const statementChildren: FamilyStatementChild[] = children.map((child) => {
    const mine = invoices.filter((i) => i.studentId === child.id)
    const toLine = (i: (typeof mine)[number]): FamilyStatementLine => ({
      invoiceId: i.id,
      invoiceNumber: i.invoiceNumber,
      kind: i.kind,
      termId: i.termId,
      termName: i.termName,
      issueDate: i.issueDate,
      dueDate: i.dueDate,
      status: i.status,
      items: linesByInvoice.get(i.id) ?? [],
      discount: i.discount,
      total: i.total,
      amountPaid: i.amountPaid,
      balance: i.balance,
    })
    // Without a current term, everything still open counts as brought
    // forward and there are no current charges.
    const current = term ? mine.filter((i) => i.termId === term.id).map(toLine) : []
    const earlierOpen = mine
      .filter((i) => (!term || i.termId !== term.id) && i.balance > 0)
      .map(toLine)
    const broughtForwardKobo = earlierOpen.reduce((s, i) => s + i.balance, 0)
    const currentChargesKobo = current.reduce((s, i) => s + i.total, 0)
    const currentPaidKobo = current.reduce((s, i) => s + i.amountPaid, 0)
    return {
      studentId: child.id,
      studentName: `${child.firstName} ${child.lastName}`,
      admissionNumber: child.admissionNumber,
      className: child.className,
      broughtForwardKobo,
      currentChargesKobo,
      currentPaidKobo,
      balanceKobo: broughtForwardKobo + currentChargesKobo - currentPaidKobo,
      current,
      earlierOpen,
    }
  })

  const guardians = await client
    .select({
      id: parents.id,
      title: parents.title,
      firstName: parents.firstName,
      lastName: parents.lastName,
    })
    .from(parents)
    .where(and(eq(parents.familyId, familyId), isNull(parents.deletedAt)))
  const nameOf = (g: (typeof guardians)[number]) =>
    `${g.title ? `${g.title} ` : ''}${g.firstName} ${g.lastName}`
  const billing = guardians.find((g) => g.id === family.billingParentId)
  const billTo = billing ? [nameOf(billing)] : guardians.map(nameOf)

  const sum = (pick: (c: FamilyStatementChild) => number) =>
    statementChildren.reduce((s, c) => s + pick(c), 0)
  return {
    familyId: family.id,
    familyNumber: family.familyNumber,
    familyName: family.name,
    address: family.address,
    billTo,
    sessionId: session?.id ?? null,
    sessionName: session?.name ?? null,
    termId: term?.id ?? null,
    termName: term?.name ?? null,
    generatedAt: new Date().toISOString(),
    children: statementChildren,
    totals: {
      broughtForwardKobo: sum((c) => c.broughtForwardKobo),
      currentChargesKobo: sum((c) => c.currentChargesKobo),
      currentPaidKobo: sum((c) => c.currentPaidKobo),
      balanceKobo: sum((c) => c.balanceKobo),
      pendingPaymentsKobo: Number(pending?.total ?? 0),
    },
  }
}

/**
 * The family bill as a guardian sees it: their own family, and only the
 * children whose finances their guardian link allows them to see.
 */
export async function guardianFamilyStatement(
  userId: string,
  query: FamilyStatementQuery,
): Promise<FamilyStatement> {
  const client = await db()
  const [guardian] = await client
    .select({ id: parents.id, familyId: parents.familyId })
    .from(parents)
    .where(and(eq(parents.userId, userId), isNull(parents.deletedAt)))
    .limit(1)
  if (!guardian?.familyId) {
    throw smsNotFound('Your children have not been grouped into a family yet. Please contact the school office.')
  }
  const today = new Date().toISOString().slice(0, 10)
  const links = await client
    .select({
      studentId: studentParents.studentId,
      activeFrom: studentParents.activeFrom,
      activeTo: studentParents.activeTo,
    })
    .from(studentParents)
    .where(
      and(eq(studentParents.parentId, guardian.id), eq(studentParents.canViewFinance, true)),
    )
  const visible = links
    .filter((l) => (!l.activeFrom || l.activeFrom <= today) && (!l.activeTo || l.activeTo >= today))
    .map((l) => l.studentId)
  return familyStatement(guardian.familyId, query, visible)
}

// ---------------------------------------------------------------------------
// Family payment (one payment at the counter, split oldest-first)
// ---------------------------------------------------------------------------

export async function recordFamilyPayment(
  familyId: string,
  input: FamilyPayment,
  actor: FinanceActor,
): Promise<FamilyPaymentResult> {
  assertBursar(actor)
  if (input.verifyImmediately && !actor.canVerify) {
    throw smsForbidden('You do not have permission to verify payments.')
  }
  const client = await db()
  const family = await familyOrThrow(client, familyId)
  const open = await client
    .select({
      id: studentInvoices.id,
      invoiceNumber: studentInvoices.invoiceNumber,
      issueDate: studentInvoices.issueDate,
      createdAt: studentInvoices.createdAt,
      balance: studentInvoices.balance,
      firstName: students.firstName,
      lastName: students.lastName,
    })
    .from(studentInvoices)
    .innerJoin(students, eq(studentInvoices.studentId, students.id))
    .where(
      and(
        eq(students.familyId, familyId),
        isNull(students.deletedAt),
        inArray(studentInvoices.status, [...OPEN_STATUSES]),
      ),
    )
  const pendingRows = open.length
    ? await client
        .select({
          invoiceId: payments.invoiceId,
          total: sql<number>`COALESCE(SUM(${payments.amount}), 0)`,
        })
        .from(payments)
        .where(
          and(
            inArray(payments.invoiceId, open.map((i) => i.id)),
            eq(payments.status, 'pending'),
          ),
        )
        .groupBy(payments.invoiceId)
    : []
  const pendingBy = new Map(pendingRows.map((r) => [r.invoiceId, Number(r.total)]))

  let plan
  try {
    plan = allocateOldestFirst(
      open.map((i) => ({
        id: i.id,
        issueDate: i.issueDate,
        createdAt: i.createdAt,
        availableKobo: i.balance - (pendingBy.get(i.id) ?? 0),
      })),
      input.amount,
    )
  } catch (e) {
    if (e instanceof AllocationError) throw smsFieldError('amount', e.message)
    throw e
  }

  const byId = new Map(open.map((i) => [i.id, i]))
  const note = [`Family payment ${family.familyNumber}`, input.notes].filter(Boolean).join(' · ')
  const allocations: FamilyPaymentAllocation[] = plan.map((a) => {
    const invoice = byId.get(a.invoiceId)!
    return {
      invoiceId: a.invoiceId,
      invoiceNumber: invoice.invoiceNumber,
      studentName: `${invoice.firstName} ${invoice.lastName}`,
      amountKobo: a.amountKobo,
    }
  })

  // Each part is its own payment row. Parts are recorded one by one; if
  // one fails the rest stop, and the result says exactly what was saved.
  let recordedKobo = 0
  let complete = true
  for (const allocation of allocations) {
    try {
      const payment = await recordPayment(
        {
          invoiceId: allocation.invoiceId,
          amount: allocation.amountKobo,
          method: input.method,
          paidAt: input.paidAt ?? null,
          providerReference: input.providerReference ?? null,
          notes: note,
          verifyImmediately: input.verifyImmediately ?? false,
        },
        actor,
      )
      allocation.paymentId = payment.id
      allocation.paymentReference = payment.paymentReference
      allocation.status = payment.status === 'verified' ? 'verified' : 'pending'
      recordedKobo += allocation.amountKobo
    } catch (e) {
      allocation.error = errorMessage(e)
      complete = false
      break
    }
  }
  if (recordedKobo === 0) {
    throw smsConflict(allocations[0]?.error ?? 'The payment could not be recorded.')
  }
  return {
    allocations,
    recordedKobo,
    verified: Boolean(input.verifyImmediately),
    complete,
  }
}
