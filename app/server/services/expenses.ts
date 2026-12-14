/**
 * Vendors, expense categories, expenses and budgets (Phase 5, §19).
 *
 * Expenses and budgets are prepared by the accountant and decided by
 * the owner through the shared approval service, so one person can
 * never both create and approve a payment. Paying an approved expense
 * writes its ledger journal in the same batch as the status change.
 */
import { and, asc, desc, eq, gte, lte, sql, type SQL } from 'drizzle-orm'
import {
  academicSessions,
  budgetLines,
  budgets,
  expenseCategories,
  expenses,
  vendors,
} from '../../database/schema'
import {
  isUniqueViolation,
  smsConflict,
  smsNotFound,
} from '../utils/http-errors'
import { createApprovalRequest } from './approvals'
import { journalStatements } from './ledger'
import { expenseJournal } from '../../shared/utils/ledger-policy'
import { runBatch, type D1BatchItem, type SmsDb } from '../utils/pagination'
import { toJsonList, toJsonModel } from '../utils/serialize'
import type {
  Budget,
  BudgetLine,
  BudgetVarianceReport,
  Expense,
  ExpenseCategory,
  Vendor,
} from '../../shared/types'
import type {
  BudgetCreate,
  BudgetListQuery,
  BudgetUpdate,
  ExpenseCategoryCreate,
  ExpenseCategoryUpdate,
  ExpenseCreate,
  ExpenseListQuery,
  ExpensePay,
  ExpenseUpdate,
  VendorCreate,
  VendorListQuery,
  VendorUpdate,
} from '../../shared/schemas'

async function db(): Promise<SmsDb> {
  return (await import('../utils/db')).db
}

// ---------------------------------------------------------------------------
// Vendors
// ---------------------------------------------------------------------------
export async function listVendors(
  query: VendorListQuery,
): Promise<{ data: Vendor[]; total: number }> {
  const client = await db()
  const where: SQL[] = []
  if (query.isActive !== undefined) {
    where.push(eq(vendors.isActive, query.isActive))
  }
  if (query.search) {
    where.push(sql`${vendors.name} like ${`%${query.search}%`}`)
  }
  const filter = where.length ? and(...where) : undefined
  const [countRow] = await client
    .select({ n: sql<number>`cast(count(*) as integer)` })
    .from(vendors)
    .where(filter)
  const rows = await client
    .select()
    .from(vendors)
    .where(filter)
    .orderBy(asc(vendors.name))
    .limit(500)
  const offset = (query.page - 1) * query.perPage
  return {
    data: toJsonList<Vendor>(rows.slice(offset, offset + query.perPage)),
    total: Number(countRow?.n ?? 0),
  }
}

export async function createVendor(input: VendorCreate): Promise<Vendor> {
  const client = await db()
  const now = new Date().toISOString()
  const row = {
    id: crypto.randomUUID(),
    name: input.name,
    contactName: input.contactName ?? null,
    email: input.email ?? null,
    phone: input.phone ?? null,
    address: input.address ?? null,
    notes: input.notes ?? null,
    isActive: input.isActive ?? true,
    createdAt: now,
    updatedAt: now,
  }
  try {
    await client.insert(vendors).values(row)
  } catch (error) {
    if (isUniqueViolation(error)) {
      throw smsConflict('A vendor with this name already exists.')
    }
    throw error
  }
  return toJsonModel<Vendor>(row)
}

export async function updateVendor(
  id: string,
  input: VendorUpdate,
): Promise<Vendor> {
  const client = await db()
  const [existing] = await client
    .select({ id: vendors.id })
    .from(vendors)
    .where(eq(vendors.id, id))
    .limit(1)
  if (!existing) throw smsNotFound('Vendor not found.')
  const now = new Date().toISOString()
  try {
    await client
      .update(vendors)
      .set({ ...input, updatedAt: now })
      .where(eq(vendors.id, id))
  } catch (error) {
    if (isUniqueViolation(error)) {
      throw smsConflict('A vendor with this name already exists.')
    }
    throw error
  }
  const [row] = await client
    .select()
    .from(vendors)
    .where(eq(vendors.id, id))
    .limit(1)
  return toJsonModel<Vendor>(row)
}

// ---------------------------------------------------------------------------
// Expense categories
// ---------------------------------------------------------------------------
export async function listExpenseCategories(): Promise<ExpenseCategory[]> {
  const client = await db()
  const rows = await client
    .select()
    .from(expenseCategories)
    .orderBy(asc(expenseCategories.name))
  return toJsonList<ExpenseCategory>(rows)
}

export async function createExpenseCategory(
  input: ExpenseCategoryCreate,
): Promise<ExpenseCategory> {
  const client = await db()
  const now = new Date().toISOString()
  const row = {
    id: crypto.randomUUID(),
    name: input.name,
    description: input.description ?? null,
    isActive: input.isActive ?? true,
    createdAt: now,
    updatedAt: now,
  }
  try {
    await client.insert(expenseCategories).values(row)
  } catch (error) {
    if (isUniqueViolation(error)) {
      throw smsConflict('An expense category with this name already exists.')
    }
    throw error
  }
  return toJsonModel<ExpenseCategory>(row)
}

export async function updateExpenseCategory(
  id: string,
  input: ExpenseCategoryUpdate,
): Promise<ExpenseCategory> {
  const client = await db()
  const [existing] = await client
    .select({ id: expenseCategories.id })
    .from(expenseCategories)
    .where(eq(expenseCategories.id, id))
    .limit(1)
  if (!existing) throw smsNotFound('Expense category not found.')
  await client
    .update(expenseCategories)
    .set({ ...input, updatedAt: new Date().toISOString() })
    .where(eq(expenseCategories.id, id))
  const [row] = await client
    .select()
    .from(expenseCategories)
    .where(eq(expenseCategories.id, id))
    .limit(1)
  return toJsonModel<ExpenseCategory>(row)
}

// ---------------------------------------------------------------------------
// Expenses
// ---------------------------------------------------------------------------
const EXPENSE_SELECT = {
  expense: expenses,
  vendorName: vendors.name,
  categoryName: expenseCategories.name,
}

function mapExpense(
  row: { expense: typeof expenses.$inferSelect; vendorName: string | null; categoryName: string | null },
): Expense {
  return {
    ...toJsonModel<Expense>(row.expense),
    vendorName: row.vendorName ?? null,
    categoryName: row.categoryName ?? null,
  }
}

async function allocateExpenseNumber(client: SmsDb): Promise<string> {
  const year = new Date().getFullYear()
  const pattern = `EXP-${year}-%`
  const [row] = await client
    .select({ n: sql<number>`cast(count(*) as integer)` })
    .from(expenses)
    .where(sql`${expenses.expenseNumber} like ${pattern}`)
  const n = Number(row?.n ?? 0) + 1
  return `EXP-${year}-${String(n).padStart(4, '0')}`
}

export async function listExpenses(
  query: ExpenseListQuery,
): Promise<{ data: Expense[]; total: number }> {
  const client = await db()
  const where: SQL[] = []
  if (query.status) where.push(eq(expenses.status, query.status))
  if (query.vendorId) where.push(eq(expenses.vendorId, query.vendorId))
  if (query.categoryId) where.push(eq(expenses.categoryId, query.categoryId))
  if (query.dateFrom) where.push(gte(expenses.expenseDate, query.dateFrom))
  if (query.dateTo) where.push(lte(expenses.expenseDate, query.dateTo))
  if (query.search) {
    where.push(sql`${expenses.description} like ${`%${query.search}%`}`)
  }
  const filter = where.length ? and(...where) : undefined
  const [countRow] = await client
    .select({ n: sql<number>`cast(count(*) as integer)` })
    .from(expenses)
    .where(filter)
  const rows = await client
    .select(EXPENSE_SELECT)
    .from(expenses)
    .leftJoin(vendors, eq(expenses.vendorId, vendors.id))
    .leftJoin(expenseCategories, eq(expenses.categoryId, expenseCategories.id))
    .where(filter)
    .orderBy(desc(expenses.expenseDate), desc(expenses.createdAt))
    .limit(500)
  const offset = (query.page - 1) * query.perPage
  return {
    data: rows.slice(offset, offset + query.perPage).map(mapExpense),
    total: Number(countRow?.n ?? 0),
  }
}

export async function getExpense(id: string): Promise<Expense> {
  const client = await db()
  const [row] = await client
    .select(EXPENSE_SELECT)
    .from(expenses)
    .leftJoin(vendors, eq(expenses.vendorId, vendors.id))
    .leftJoin(expenseCategories, eq(expenses.categoryId, expenseCategories.id))
    .where(eq(expenses.id, id))
    .limit(1)
  if (!row) throw smsNotFound('Expense not found.')
  return mapExpense(row)
}

export async function createExpense(
  input: ExpenseCreate,
  actorUserId: string,
): Promise<Expense> {
  const client = await db()
  const now = new Date().toISOString()
  const expenseNumber = await allocateExpenseNumber(client)
  const id = crypto.randomUUID()
  try {
    await client.insert(expenses).values({
      id,
      expenseNumber,
      vendorId: input.vendorId ?? null,
      categoryId: input.categoryId ?? null,
      expenseDate: input.expenseDate,
      description: input.description,
      amountKobo: input.amountKobo,
      status: 'draft',
      notes: input.notes ?? null,
      createdById: actorUserId,
      createdAt: now,
      updatedAt: now,
    })
  } catch (error) {
    if (isUniqueViolation(error)) {
      throw smsConflict('Expense numbers collided. Please retry.')
    }
    throw error
  }
  return getExpense(id)
}

async function loadExpenseRow(
  client: SmsDb,
  id: string,
): Promise<typeof expenses.$inferSelect> {
  const [row] = await client
    .select()
    .from(expenses)
    .where(eq(expenses.id, id))
    .limit(1)
  if (!row) throw smsNotFound('Expense not found.')
  return row
}

export async function updateExpense(
  id: string,
  input: ExpenseUpdate,
): Promise<Expense> {
  const client = await db()
  const row = await loadExpenseRow(client, id)
  if (row.status !== 'draft' && row.status !== 'rejected') {
    throw smsConflict('Only draft or rejected expenses can be edited.')
  }
  await client
    .update(expenses)
    .set({
      ...input,
      // Editing a rejected expense returns it to draft for resubmission.
      status: 'draft',
      rejectionReason: null,
      updatedAt: new Date().toISOString(),
    })
    .where(eq(expenses.id, id))
  return getExpense(id)
}

/**
 * Submits an expense for approval. The approval step is always the
 * owner (finance controller), satisfying separation of duties.
 */
export async function submitExpense(
  id: string,
  actorUserId: string,
): Promise<Expense> {
  const client = await db()
  const row = await loadExpenseRow(client, id)
  if (row.status !== 'draft' && row.status !== 'rejected') {
    throw smsConflict(
      `Only draft or rejected expenses can be submitted (current: ${row.status}).`,
    )
  }
  const approval = await createApprovalRequest(
    {
      resourceType: 'expense',
      resourceId: id,
      requestKind: 'expense_payment',
      payload: { expenseId: id, amountKobo: row.amountKobo },
      approverRoleSlugs: ['owner'],
    },
    actorUserId,
  )
  const now = new Date().toISOString()
  await client
    .update(expenses)
    .set({
      status: 'submitted',
      approvalRequestId: approval.id,
      submittedById: actorUserId,
      submittedAt: now,
      rejectionReason: null,
      updatedAt: now,
    })
    .where(eq(expenses.id, id))
  return getExpense(id)
}

/** Applies the owner's decision (called by the approval finaliser). */
export async function applyExpenseDecision(
  id: string,
  status: 'approved' | 'rejected',
  decidedById: string | null,
  notes: string | null,
): Promise<void> {
  const client = await db()
  const row = await loadExpenseRow(client, id)
  if (row.status !== 'submitted') return
  const now = new Date().toISOString()
  await client
    .update(expenses)
    .set({
      status,
      approvedById: status === 'approved' ? decidedById : null,
      approvedAt: status === 'approved' ? now : null,
      rejectionReason: status === 'rejected' ? notes : null,
      updatedAt: now,
    })
    .where(eq(expenses.id, id))
}

/**
 * Pays an approved expense: status change and ledger journal commit
 * together, so a paid expense always has its double entry.
 */
export async function payExpense(
  id: string,
  input: ExpensePay,
  actorUserId: string,
): Promise<Expense> {
  const client = await db()
  const row = await loadExpenseRow(client, id)
  if (row.status !== 'approved') {
    throw smsConflict(
      `Only approved expenses can be paid (current: ${row.status}).`,
    )
  }
  const now = new Date().toISOString()
  const { statements } = journalStatements(client, {
    idempotencyKey: `expense:${id}:paid`,
    sourceType: 'expense',
    sourceId: id,
    memo: `Expense ${row.expenseNumber}`,
    postedById: actorUserId,
    postedAt: now,
    lines: expenseJournal(
      row.amountKobo,
      input.method,
      `Expense ${row.expenseNumber}`,
    ),
  })
  await runBatch(client, [
    client
      .update(expenses)
      .set({
        status: 'paid',
        paidAt: input.paidAt ?? now,
        paidById: actorUserId,
        paymentMethod: input.method,
        paymentReference: input.paymentReference ?? null,
        updatedAt: now,
      })
      .where(eq(expenses.id, id)),
    ...statements,
  ])
  return getExpense(id)
}

export async function voidExpense(
  id: string,
  actorUserId: string,
): Promise<Expense> {
  const client = await db()
  const row = await loadExpenseRow(client, id)
  if (row.status === 'paid') {
    throw smsConflict('A paid expense cannot be voided.')
  }
  await client
    .update(expenses)
    .set({ status: 'void', updatedAt: new Date().toISOString() })
    .where(eq(expenses.id, id))
  return getExpense(id)
}

// ---------------------------------------------------------------------------
// Budgets
// ---------------------------------------------------------------------------
async function loadBudgetLines(
  client: SmsDb,
  budgetId: string,
): Promise<BudgetLine[]> {
  const rows = await client
    .select({
      line: budgetLines,
      categoryName: expenseCategories.name,
    })
    .from(budgetLines)
    .leftJoin(
      expenseCategories,
      eq(budgetLines.categoryId, expenseCategories.id),
    )
    .where(eq(budgetLines.budgetId, budgetId))
    .orderBy(asc(budgetLines.description))
  return rows.map((row) => ({
    ...toJsonModel<BudgetLine>(row.line),
    categoryName: row.categoryName ?? null,
  }))
}

async function mapBudget(
  client: SmsDb,
  row: typeof budgets.$inferSelect,
  withLines: boolean,
): Promise<Budget> {
  const [session] = await client
    .select({ name: academicSessions.name })
    .from(academicSessions)
    .where(eq(academicSessions.id, row.sessionId))
    .limit(1)
  const budget: Budget = {
    ...toJsonModel<Budget>(row),
    sessionName: session?.name ?? '',
  }
  if (withLines) budget.lines = await loadBudgetLines(client, row.id)
  return budget
}

export async function listBudgets(
  query: BudgetListQuery,
): Promise<{ data: Budget[]; total: number }> {
  const client = await db()
  const where: SQL[] = []
  if (query.sessionId) where.push(eq(budgets.sessionId, query.sessionId))
  if (query.status) where.push(eq(budgets.status, query.status))
  const filter = where.length ? and(...where) : undefined
  const [countRow] = await client
    .select({ n: sql<number>`cast(count(*) as integer)` })
    .from(budgets)
    .where(filter)
  const rows = await client
    .select()
    .from(budgets)
    .where(filter)
    .orderBy(desc(budgets.createdAt))
    .limit(200)
  const offset = (query.page - 1) * query.perPage
  const page = rows.slice(offset, offset + query.perPage)
  return {
    data: await Promise.all(page.map((row) => mapBudget(client, row, false))),
    total: Number(countRow?.n ?? 0),
  }
}

export async function getBudget(id: string): Promise<Budget> {
  const client = await db()
  const [row] = await client
    .select()
    .from(budgets)
    .where(eq(budgets.id, id))
    .limit(1)
  if (!row) throw smsNotFound('Budget not found.')
  return mapBudget(client, row, true)
}

function plannedTotal(
  lines: readonly { plannedKobo: number }[],
): number {
  return lines.reduce((sum, line) => sum + line.plannedKobo, 0)
}

export async function createBudget(
  input: BudgetCreate,
  actorUserId: string,
): Promise<Budget> {
  const client = await db()
  const id = crypto.randomUUID()
  const now = new Date().toISOString()
  await runBatch(client, [
    client.insert(budgets).values({
      id,
      sessionId: input.sessionId,
      name: input.name,
      status: 'draft',
      totalKobo: plannedTotal(input.lines),
      notes: input.notes ?? null,
      createdById: actorUserId,
      createdAt: now,
      updatedAt: now,
    }),
    ...input.lines.map((line) =>
      client.insert(budgetLines).values({
        budgetId: id,
        categoryId: line.categoryId ?? null,
        description: line.description,
        plannedKobo: line.plannedKobo,
        createdAt: now,
        updatedAt: now,
      }),
    ),
  ])
  return getBudget(id)
}

export async function updateBudget(
  id: string,
  input: BudgetUpdate,
): Promise<Budget> {
  const client = await db()
  const [row] = await client
    .select()
    .from(budgets)
    .where(eq(budgets.id, id))
    .limit(1)
  if (!row) throw smsNotFound('Budget not found.')
  if (row.status !== 'draft' && row.status !== 'rejected') {
    throw smsConflict('Only draft or rejected budgets can be edited.')
  }
  const now = new Date().toISOString()
  const statements: D1BatchItem[] = [
    client
      .update(budgets)
      .set({
        name: input.name ?? row.name,
        notes: input.notes !== undefined ? input.notes : row.notes,
        totalKobo: input.lines
          ? plannedTotal(input.lines)
          : row.totalKobo,
        status: 'draft',
        rejectionReason: null,
        updatedAt: now,
      })
      .where(eq(budgets.id, id)),
  ]
  if (input.lines) {
    statements.push(
      client
        .delete(budgetLines)
        .where(eq(budgetLines.budgetId, id)) as unknown as D1BatchItem,
      ...input.lines.map((line) =>
        client.insert(budgetLines).values({
          budgetId: id,
          categoryId: line.categoryId ?? null,
          description: line.description,
          plannedKobo: line.plannedKobo,
          createdAt: now,
          updatedAt: now,
        }),
      ),
    )
  }
  await runBatch(client, statements)
  return getBudget(id)
}

export async function submitBudget(
  id: string,
  actorUserId: string,
): Promise<Budget> {
  const client = await db()
  const [row] = await client
    .select()
    .from(budgets)
    .where(eq(budgets.id, id))
    .limit(1)
  if (!row) throw smsNotFound('Budget not found.')
  if (row.status !== 'draft' && row.status !== 'rejected') {
    throw smsConflict(
      `Only draft or rejected budgets can be submitted (current: ${row.status}).`,
    )
  }
  const approval = await createApprovalRequest(
    {
      resourceType: 'budget',
      resourceId: id,
      requestKind: 'budget_approval',
      payload: { budgetId: id, totalKobo: row.totalKobo },
      approverRoleSlugs: ['owner'],
    },
    actorUserId,
  )
  const now = new Date().toISOString()
  await client
    .update(budgets)
    .set({
      status: 'submitted',
      approvalRequestId: approval.id,
      submittedById: actorUserId,
      submittedAt: now,
      rejectionReason: null,
      updatedAt: now,
    })
    .where(eq(budgets.id, id))
  return getBudget(id)
}

/** Applies the owner's decision (called by the approval finaliser). */
export async function applyBudgetDecision(
  id: string,
  status: 'approved' | 'rejected',
  decidedById: string | null,
  notes: string | null,
): Promise<void> {
  const client = await db()
  const [row] = await client
    .select()
    .from(budgets)
    .where(eq(budgets.id, id))
    .limit(1)
  if (!row || row.status !== 'submitted') return
  const now = new Date().toISOString()
  await client
    .update(budgets)
    .set({
      status,
      approvedById: status === 'approved' ? decidedById : null,
      approvedAt: status === 'approved' ? now : null,
      rejectionReason: status === 'rejected' ? notes : null,
      updatedAt: now,
    })
    .where(eq(budgets.id, id))
}

/**
 * Planned vs actual spend per category. Actuals are paid expenses in the
 * budget's session window (all time when the session has no dates).
 */
export async function budgetVariance(
  id: string,
): Promise<BudgetVarianceReport> {
  const client = await db()
  const budget = await getBudget(id)
  const [session] = await client
    .select({
      startDate: academicSessions.startDate,
      endDate: academicSessions.endDate,
    })
    .from(academicSessions)
    .where(eq(academicSessions.id, budget.sessionId))
    .limit(1)

  const where: SQL[] = [eq(expenses.status, 'paid')]
  if (session?.startDate) {
    where.push(gte(expenses.expenseDate, session.startDate))
  }
  if (session?.endDate) where.push(lte(expenses.expenseDate, session.endDate))
  const actuals = await client
    .select({
      categoryId: expenses.categoryId,
      total: sql<number>`cast(coalesce(sum(${expenses.amountKobo}), 0) as integer)`,
    })
    .from(expenses)
    .where(and(...where))
    .groupBy(expenses.categoryId)
  const actualByCategory = new Map(
    actuals.map((row) => [row.categoryId, Number(row.total)] as const),
  )

  const lines = budget.lines ?? []
  const plannedByCategory = new Map<string | null, number>()
  const nameByCategory = new Map<string | null, string>()
  for (const line of lines) {
    const key = line.categoryId ?? null
    plannedByCategory.set(
      key,
      (plannedByCategory.get(key) ?? 0) + line.plannedKobo,
    )
    nameByCategory.set(key, line.categoryName ?? 'Uncategorised')
  }
  const rows = [...plannedByCategory.entries()].map(([categoryId, planned]) => {
    const actualKobo = actualByCategory.get(categoryId) ?? 0
    return {
      categoryId,
      categoryName: nameByCategory.get(categoryId) ?? 'Uncategorised',
      plannedKobo: planned,
      actualKobo,
      varianceKobo: planned - actualKobo,
    }
  })
  const plannedKobo = rows.reduce((sum, row) => sum + row.plannedKobo, 0)
  const actualKobo = rows.reduce((sum, row) => sum + row.actualKobo, 0)
  return {
    budgetId: id,
    plannedKobo,
    actualKobo,
    varianceKobo: plannedKobo - actualKobo,
    rows,
  }
}
