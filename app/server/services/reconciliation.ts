/**
 * Manual bank reconciliation (Phase 5, §19).
 *
 * The accountant records statement lines by hand and matches each line
 * to one verified payment or one paid expense. No CSV import, mapping
 * or dedupe pipeline exists by design. A statement can only be closed
 * once its matched movements agree with the bank's closing balance;
 * closing locks the period (no new lines, no new matches).
 */
import { and, asc, desc, eq, sql, type SQL } from 'drizzle-orm'
import {
  bankAccounts,
  bankReconciliations,
  bankStatementLines,
  bankStatements,
  expenses,
  payments,
} from '../../database/schema'
import {
  isUniqueViolation,
  smsConflict,
  smsNotFound,
} from '../utils/http-errors'
import { reconcileStatement } from '../../shared/utils/ledger-policy'
import { runBatch, type D1BatchItem, type SmsDb } from '../utils/pagination'
import { toJsonList, toJsonModel } from '../utils/serialize'
import type {
  BankAccount,
  BankStatement,
  BankStatementLine,
  ReconciliationSummary,
} from '../../shared/types'
import type {
  BankAccountCreate,
  BankAccountUpdate,
  BankLineCreate,
  BankMatch,
  BankStatementCreate,
  BankStatementListQuery,
} from '../../shared/schemas'

async function db(): Promise<SmsDb> {
  return (await import('../utils/db')).db
}

export async function listBankAccounts(): Promise<BankAccount[]> {
  const client = await db()
  const rows = await client
    .select()
    .from(bankAccounts)
    .orderBy(asc(bankAccounts.name))
  return toJsonList<BankAccount>(rows)
}

export async function createBankAccount(
  input: BankAccountCreate,
): Promise<BankAccount> {
  const client = await db()
  const now = new Date().toISOString()
  const row = {
    id: crypto.randomUUID(),
    name: input.name,
    bankName: input.bankName,
    accountNumber: input.accountNumber,
    ledgerAccountId: input.ledgerAccountId ?? 'ledger-account-1010',
    isActive: input.isActive ?? true,
    createdAt: now,
    updatedAt: now,
  }
  try {
    await client.insert(bankAccounts).values(row)
  } catch (error) {
    if (isUniqueViolation(error)) {
      throw smsConflict(
        'A bank account with this bank and number already exists.',
      )
    }
    throw error
  }
  return toJsonModel<BankAccount>(row)
}

export async function updateBankAccount(
  id: string,
  input: BankAccountUpdate,
): Promise<BankAccount> {
  const client = await db()
  const [existing] = await client
    .select({ id: bankAccounts.id })
    .from(bankAccounts)
    .where(eq(bankAccounts.id, id))
    .limit(1)
  if (!existing) throw smsNotFound('Bank account not found.')
  await client
    .update(bankAccounts)
    .set({ ...input, updatedAt: new Date().toISOString() })
    .where(eq(bankAccounts.id, id))
  const [row] = await client
    .select()
    .from(bankAccounts)
    .where(eq(bankAccounts.id, id))
    .limit(1)
  return toJsonModel<BankAccount>(row)
}

export async function listBankStatements(
  query: BankStatementListQuery,
): Promise<{ data: BankStatement[]; total: number }> {
  const client = await db()
  const where: SQL[] = []
  if (query.bankAccountId) {
    where.push(eq(bankStatements.bankAccountId, query.bankAccountId))
  }
  if (query.status) where.push(eq(bankStatements.status, query.status))
  const filter = where.length ? and(...where) : undefined
  const [countRow] = await client
    .select({ n: sql<number>`cast(count(*) as integer)` })
    .from(bankStatements)
    .where(filter)
  const rows = await client
    .select({
      statement: bankStatements,
      bankAccountName: bankAccounts.name,
    })
    .from(bankStatements)
    .innerJoin(bankAccounts, eq(bankStatements.bankAccountId, bankAccounts.id))
    .where(filter)
    .orderBy(desc(bankStatements.periodEnd))
    .limit(200)
  const offset = (query.page - 1) * query.perPage
  return {
    data: rows
      .slice(offset, offset + query.perPage)
      .map((row) => ({
        ...toJsonModel<BankStatement>(row.statement),
        bankAccountName: row.bankAccountName,
      })),
    total: Number(countRow?.n ?? 0),
  }
}

async function loadStatement(
  client: SmsDb,
  id: string,
): Promise<typeof bankStatements.$inferSelect> {
  const [row] = await client
    .select()
    .from(bankStatements)
    .where(eq(bankStatements.id, id))
    .limit(1)
  if (!row) throw smsNotFound('Bank statement not found.')
  return row
}

/** Lines for a statement, oldest first. */
export async function listStatementLines(
  statementId: string,
): Promise<BankStatementLine[]> {
  const client = await db()
  const rows = await client
    .select()
    .from(bankStatementLines)
    .where(eq(bankStatementLines.statementId, statementId))
    .orderBy(asc(bankStatementLines.lineDate), asc(bankStatementLines.createdAt))
  return toJsonList<BankStatementLine>(rows)
}

/** Reconciliation summary computed from the statement's own lines. */
export async function getReconciliationSummary(
  statementId: string,
): Promise<ReconciliationSummary> {
  const client = await db()
  const statement = await loadStatement(client, statementId)
  const lines = await listStatementLines(statementId)
  const result = reconcileStatement({
    openingBalanceKobo: statement.openingBalanceKobo,
    closingBalanceKobo: statement.closingBalanceKobo,
    lines: lines.map((line) => ({
      amountKobo: line.amountKobo,
      status: line.status,
    })),
  })
  return {
    statementId,
    status: statement.status,
    openingBalanceKobo: statement.openingBalanceKobo,
    closingBalanceKobo: statement.closingBalanceKobo,
    ...result,
    lines,
  }
}

export async function createBankStatement(
  input: BankStatementCreate,
  actorUserId: string,
): Promise<BankStatement> {
  const client = await db()
  const [account] = await client
    .select({ id: bankAccounts.id, name: bankAccounts.name })
    .from(bankAccounts)
    .where(eq(bankAccounts.id, input.bankAccountId))
    .limit(1)
  if (!account) throw smsNotFound('Bank account not found.')
  const now = new Date().toISOString()
  const row = {
    id: crypto.randomUUID(),
    bankAccountId: input.bankAccountId,
    periodStart: input.periodStart,
    periodEnd: input.periodEnd,
    openingBalanceKobo: input.openingBalanceKobo,
    closingBalanceKobo: input.closingBalanceKobo,
    status: 'open' as const,
    notes: input.notes ?? null,
    createdById: actorUserId,
    createdAt: now,
    updatedAt: now,
  }
  try {
    await client.insert(bankStatements).values(row)
  } catch (error) {
    if (isUniqueViolation(error)) {
      throw smsConflict(
        'A statement for this bank account and period already exists.',
      )
    }
    throw error
  }
  return { ...toJsonModel<BankStatement>(row), bankAccountName: account.name }
}

export async function addStatementLine(
  statementId: string,
  input: BankLineCreate,
): Promise<BankStatementLine> {
  const client = await db()
  const statement = await loadStatement(client, statementId)
  if (statement.status === 'closed') {
    throw smsConflict('This statement period is closed; no lines can be added.')
  }
  if (input.amountKobo === 0) {
    throw smsConflict('A statement line needs a non-zero amount.')
  }
  const now = new Date().toISOString()
  const row = {
    id: crypto.randomUUID(),
    statementId,
    lineDate: input.lineDate,
    description: input.description,
    amountKobo: input.amountKobo,
    reference: input.reference ?? null,
    status: 'unmatched' as const,
    matchedPaymentId: null,
    matchedExpenseId: null,
    matchedAt: null,
    matchedById: null,
    createdAt: now,
    updatedAt: now,
  }
  await client.insert(bankStatementLines).values(row)
  return toJsonModel<BankStatementLine>(row)
}

/**
 * Matches one statement line to one verified payment (money in) or one
 * paid expense (money out). The line, the match row and the recorded
 * reconciliation commit together.
 */
export async function matchStatementLine(
  lineId: string,
  input: BankMatch,
  actorUserId: string,
): Promise<ReconciliationSummary> {
  const client = await db()
  const [line] = await client
    .select()
    .from(bankStatementLines)
    .where(eq(bankStatementLines.id, lineId))
    .limit(1)
  if (!line) throw smsNotFound('Statement line not found.')
  const statement = await loadStatement(client, line.statementId)
  if (statement.status === 'closed') {
    throw smsConflict('This statement period is closed; it cannot be changed.')
  }
  if (line.status === 'matched') {
    throw smsConflict('This statement line is already matched.')
  }

  let paymentId: string | null = null
  let expenseId: string | null = null

  if (input.paymentId) {
    if (line.amountKobo <= 0) {
      throw smsConflict('Money-out lines can only be matched to expenses.')
    }
    const [payment] = await client
      .select({
        id: payments.id,
        amount: payments.amount,
        status: payments.status,
        invoiceId: payments.invoiceId,
      })
      .from(payments)
      .where(eq(payments.id, input.paymentId))
      .limit(1)
    if (!payment) throw smsNotFound('Payment not found.')
    if (payment.status !== 'verified') {
      throw smsConflict('Only verified payments can be reconciled.')
    }
    if (payment.amount !== line.amountKobo) {
      throw smsConflict(
        'The statement line amount does not match the payment amount.',
      )
    }
    const [existingMatch] = await client
      .select({ id: bankStatementLines.id })
      .from(bankStatementLines)
      .where(eq(bankStatementLines.matchedPaymentId, payment.id))
      .limit(1)
    if (existingMatch) {
      throw smsConflict('This payment is already matched to a statement line.')
    }
    paymentId = payment.id
  } else if (input.expenseId) {
    if (line.amountKobo >= 0) {
      throw smsConflict('Money-in lines can only be matched to payments.')
    }
    const [expense] = await client
      .select({
        id: expenses.id,
        amountKobo: expenses.amountKobo,
        status: expenses.status,
      })
      .from(expenses)
      .where(eq(expenses.id, input.expenseId))
      .limit(1)
    if (!expense) throw smsNotFound('Expense not found.')
    if (expense.status !== 'paid') {
      throw smsConflict('Only paid expenses can be reconciled.')
    }
    if (-expense.amountKobo !== line.amountKobo) {
      throw smsConflict(
        'The statement line amount does not match the expense amount.',
      )
    }
    const [existingMatch] = await client
      .select({ id: bankStatementLines.id })
      .from(bankStatementLines)
      .where(eq(bankStatementLines.matchedExpenseId, expense.id))
      .limit(1)
    if (existingMatch) {
      throw smsConflict('This expense is already matched to a statement line.')
    }
    expenseId = expense.id
  }

  const now = new Date().toISOString()
  await runBatch(client, [
    client
      .update(bankStatementLines)
      .set({
        status: 'matched',
        matchedPaymentId: paymentId,
        matchedExpenseId: expenseId,
        matchedAt: now,
        matchedById: actorUserId,
        updatedAt: now,
      })
      .where(eq(bankStatementLines.id, lineId)),
    client.insert(bankReconciliations).values({
      statementId: line.statementId,
      statementLineId: lineId,
      paymentId,
      expenseId,
      amountKobo: Math.abs(line.amountKobo),
      matchedById: actorUserId,
      matchedAt: now,
      createdAt: now,
    }),
  ])
  return getReconciliationSummary(line.statementId)
}

/** Undoes a match so the line can be matched again. */
export async function unmatchStatementLine(
  lineId: string,
  actorUserId: string,
): Promise<ReconciliationSummary> {
  const client = await db()
  const [line] = await client
    .select()
    .from(bankStatementLines)
    .where(eq(bankStatementLines.id, lineId))
    .limit(1)
  if (!line) throw smsNotFound('Statement line not found.')
  const statement = await loadStatement(client, line.statementId)
  if (statement.status === 'closed') {
    throw smsConflict('This statement period is closed; it cannot be changed.')
  }
  if (line.status !== 'matched') {
    throw smsConflict('This statement line is not matched.')
  }
  const now = new Date().toISOString()
  const statements: D1BatchItem[] = [
    client
      .update(bankStatementLines)
      .set({
        status: 'unmatched',
        matchedPaymentId: null,
        matchedExpenseId: null,
        matchedAt: null,
        matchedById: null,
        updatedAt: now,
      })
      .where(eq(bankStatementLines.id, lineId)),
    client
      .update(bankReconciliations)
      .set({ unmatchedAt: now, unmatchedById: actorUserId })
      .where(
        and(
          eq(bankReconciliations.statementLineId, lineId),
          sql`${bankReconciliations.unmatchedAt} is null`,
        ),
      ),
  ]
  await runBatch(client, statements)
  return getReconciliationSummary(line.statementId)
}

/**
 * Locks the period. Closing is refused while the statement does not
 * reconcile, so a closed period always proves its arithmetic.
 */
export async function closeBankStatement(
  statementId: string,
  actorUserId: string,
): Promise<ReconciliationSummary> {
  const client = await db()
  const statement = await loadStatement(client, statementId)
  if (statement.status === 'closed') {
    throw smsConflict('This statement period is already closed.')
  }
  const summary = await getReconciliationSummary(statementId)
  if (!summary.reconciled) {
    throw smsConflict(
      `The statement does not reconcile: difference ${summary.differenceKobo} kobo, ${summary.unmatchedCount} unmatched line(s).`,
    )
  }
  const now = new Date().toISOString()
  await client
    .update(bankStatements)
    .set({
      status: 'closed',
      closedAt: now,
      closedById: actorUserId,
      updatedAt: now,
    })
    .where(eq(bankStatements.id, statementId))
  return getReconciliationSummary(statementId)
}
