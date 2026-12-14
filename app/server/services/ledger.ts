/**
 * Double-entry ledger service (Phase 5, requirements §19).
 *
 * The finance sub-ledger (invoices, payments, refunds) records what the
 * school is owed and has received; this module turns each business
 * event into one balanced journal so the accounts can be reported on.
 *
 * Posting is idempotent: `ledger_transactions.idempotency_key` is
 * unique, so replaying a verification/refund/payroll payment cannot
 * double-post. Callers compose {@link journalStatements} into the same
 * D1 batch as their domain write, which keeps the journal and the
 * business record atomic.
 */
import { and, asc, desc, eq, gte, lte, sql, type SQL } from 'drizzle-orm'
import {
  ledgerAccounts,
  ledgerEntries,
  ledgerTransactions,
} from '../../database/schema'
import type { LedgerAccount } from '../../shared/types'
import {
  CHART_OF_ACCOUNTS,
  accountBalance,
  type ChartAccountType,
  type LedgerLine,
} from '../../shared/utils/ledger-policy'
import { toJsonList, toJsonModel } from '../utils/serialize'
import { runBatch, type D1BatchItem, type SmsDb } from '../utils/pagination'

async function db(): Promise<SmsDb> {
  return (await import('../utils/db')).db
}

export type LedgerSourceType =
  | 'invoice'
  | 'payment'
  | 'refund'
  | 'invoice_adjustment'
  | 'expense'
  | 'payroll'
  | 'opening'
  | 'manual'

export interface PostJournalInput {
  /** Unique per business event, e.g. `payment:<id>:verified`. */
  idempotencyKey: string
  sourceType: LedgerSourceType
  sourceId?: string | null
  memo?: string | null
  postedById?: string | null
  postedAt?: string
  /** Lines must already be balanced (see `shared/utils/ledger-policy`). */
  lines: readonly LedgerLine[]
}

export interface JournalContext {
  transactionId: string
  postedAt: string
}

/**
 * Builds the insert statements for one journal without touching D1.
 * The transaction id and timestamp are returned so suppliers of a
 * pre-built statement can reference them (tests assert on the shape).
 */
export function journalStatements(
  client: SmsDb,
  input: PostJournalInput,
): { statements: D1BatchItem[]; context: JournalContext } {
  const postedAt = input.postedAt ?? new Date().toISOString()
  const transactionId = crypto.randomUUID()
  const statements: D1BatchItem[] = [
    client.insert(ledgerTransactions).values({
      id: transactionId,
      idempotencyKey: input.idempotencyKey,
      sourceType: input.sourceType,
      sourceId: input.sourceId ?? null,
      memo: input.memo ?? null,
      postedAt,
      postedById: input.postedById ?? null,
      createdAt: postedAt,
    }),
    ...input.lines.map((line) =>
      client.insert(ledgerEntries).values({
        transactionId,
        accountId: line.accountId,
        debitKobo: line.debitKobo,
        creditKobo: line.creditKobo,
        memo: line.memo ?? input.memo ?? null,
        createdAt: postedAt,
      }),
    ),
  ]
  return { statements, context: { transactionId, postedAt } }
}

/**
 * Posts a journal in its own batch. Domain services that already write
 * a batch should call {@link journalStatements} and push the result
 * instead, so both writes commit together.
 */
export async function postJournal(
  input: PostJournalInput,
): Promise<JournalContext> {
  const client = await db()
  const { statements, context } = journalStatements(client, input)
  await runBatch(client, statements)
  return context
}

/** Chart of accounts, ordered by code. */
export async function listLedgerAccounts(): Promise<LedgerAccount[]> {
  const client = await db()
  const rows = await client
    .select()
    .from(ledgerAccounts)
    .orderBy(asc(ledgerAccounts.code))
  return toJsonList<LedgerAccount>(rows)
}

/**
 * Inserts the seed chart of accounts when missing. Safe to call from
 * the seeder or a smoke test; the migration also seeds the same rows.
 */
export async function ensureChartOfAccounts(): Promise<void> {
  const client = await db()
  const existing = await client
    .select({ id: ledgerAccounts.id })
    .from(ledgerAccounts)
    .limit(1)
  if (existing.length > 0) return
  const now = new Date().toISOString()
  await client.insert(ledgerAccounts).values(
    CHART_OF_ACCOUNTS.map((account) => ({
      id: account.id,
      code: account.code,
      name: account.name,
      type: account.type,
      description: null,
      isActive: true,
      createdAt: now,
      updatedAt: now,
    })),
  )
}

export interface TrialBalanceAccount extends LedgerAccount {
  debitKobo: number
  creditKobo: number
  balanceKobo: number
}

/**
 * Trial balance across every account. Debits must equal credits; the
 * `balanced` flag is the runtime invariant check.
 */
export async function trialBalance(): Promise<{
  accounts: TrialBalanceAccount[]
  totals: { debitKobo: number; creditKobo: number; balanced: boolean }
}> {
  const client = await db()
  const accounts = await client
    .select()
    .from(ledgerAccounts)
    .orderBy(asc(ledgerAccounts.code))
  const sums = await client
    .select({
      accountId: ledgerEntries.accountId,
      debitKobo: sql<number>`cast(coalesce(sum(${ledgerEntries.debitKobo}), 0) as integer)`,
      creditKobo: sql<number>`cast(coalesce(sum(${ledgerEntries.creditKobo}), 0) as integer)`,
    })
    .from(ledgerEntries)
    .groupBy(ledgerEntries.accountId)
  const byAccount = new Map(
    sums.map((row) => [row.accountId, row] as const),
  )

  const rows = accounts.map((account) => {
    const sum = byAccount.get(account.id)
    const entries = [
      {
        debitKobo: Number(sum?.debitKobo ?? 0),
        creditKobo: Number(sum?.creditKobo ?? 0),
      },
    ]
    return {
      ...toJsonModel<LedgerAccount>(account),
      debitKobo: entries[0]!.debitKobo,
      creditKobo: entries[0]!.creditKobo,
      balanceKobo: accountBalance(
        account.type as ChartAccountType,
        entries,
      ),
    }
  })
  const debitKobo = rows.reduce((sum, row) => sum + row.debitKobo, 0)
  const creditKobo = rows.reduce((sum, row) => sum + row.creditKobo, 0)
  return {
    accounts: rows,
    totals: { debitKobo, creditKobo, balanced: debitKobo === creditKobo },
  }
}

export interface LedgerEntryQuery {
  accountId?: string
  from?: string
  to?: string
}

/** Recent journal lines with their transaction and account labels. */
export async function listLedgerEntries(
  query: LedgerEntryQuery = {},
): Promise<{
  data: {
    id: string
    transactionId: string
    postedAt: string
    sourceType: string
    sourceId: string | null
    memo: string | null
    accountId: string
    accountCode: string
    accountName: string
    debitKobo: number
    creditKobo: number
  }[]
}> {
  const client = await db()
  const where: SQL[] = []
  if (query.accountId) where.push(eq(ledgerEntries.accountId, query.accountId))
  if (query.from) where.push(gte(ledgerTransactions.postedAt, query.from))
  if (query.to) where.push(lte(ledgerTransactions.postedAt, `${query.to}T23:59:59`))
  const rows = await client
    .select({
      id: ledgerEntries.id,
      transactionId: ledgerEntries.transactionId,
      postedAt: ledgerTransactions.postedAt,
      sourceType: ledgerTransactions.sourceType,
      sourceId: ledgerTransactions.sourceId,
      memo: ledgerTransactions.memo,
      accountId: ledgerEntries.accountId,
      accountCode: ledgerAccounts.code,
      accountName: ledgerAccounts.name,
      debitKobo: ledgerEntries.debitKobo,
      creditKobo: ledgerEntries.creditKobo,
    })
    .from(ledgerEntries)
    .innerJoin(
      ledgerTransactions,
      eq(ledgerEntries.transactionId, ledgerTransactions.id),
    )
    .innerJoin(ledgerAccounts, eq(ledgerEntries.accountId, ledgerAccounts.id))
    .where(where.length ? and(...where) : undefined)
    .orderBy(desc(ledgerTransactions.postedAt), asc(ledgerAccounts.code))
    .limit(500)
  return { data: rows }
}
