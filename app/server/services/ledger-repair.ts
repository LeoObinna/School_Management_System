/**
 * One-off correction for money recorded before the books existed or
 * before the ledger fixes (workflow audit, December 2026, go-live list).
 *
 * Three gaps, filled in this order so the books stay balanced:
 *  1. Bills issued without their charge journal (issued before the
 *     ledger, or by an old path). The charge is the bill's total plus any
 *     write-offs already in the books, so adjustments are not counted twice.
 *  2. Confirmed payments without their payment journal ("record and
 *     verify now" used to skip it). A refunded payment is included only
 *     when its refund is already in the books, so the pair nets out.
 *  3. Void bills whose charge is still in the books (voids used to leave
 *     it standing).
 *
 * Every journal uses the same key the normal path uses, so running this
 * twice, or a later normal posting, can never double an entry. A preview
 * (dryRun) changes nothing.
 */
import { and, eq, inArray, sql } from 'drizzle-orm'
import {
  ledgerEntries,
  ledgerTransactions,
  payments,
  studentInvoices,
} from '../../database/schema'
import {
  LEDGER,
  invoiceIssueJournal,
  openingBalanceJournal,
  paymentJournal,
} from '../../shared/utils/ledger-policy'
import { journalStatements } from './ledger'
import { invoiceReversalStatements } from './finance'
import { runBatch, type SmsDb } from '../utils/pagination'
import type { LedgerRepairResult } from '../../shared/types'

async function db(): Promise<SmsDb> {
  return (await import('../utils/db')).db
}

async function existingKeys(client: SmsDb, keys: string[]): Promise<Set<string>> {
  const found = new Set<string>()
  for (let i = 0; i < keys.length; i += 90) {
    const chunk = keys.slice(i, i + 90)
    if (chunk.length === 0) continue
    const rows = await client
      .select({ key: ledgerTransactions.idempotencyKey })
      .from(ledgerTransactions)
      .where(inArray(ledgerTransactions.idempotencyKey, chunk))
    for (const r of rows) found.add(r.key)
  }
  return found
}

/** Write-offs already credited to receivable for each bill. */
async function postedWriteOffs(client: SmsDb, invoiceIds: string[]): Promise<Map<string, number>> {
  const totals = new Map<string, number>()
  for (let i = 0; i < invoiceIds.length; i += 90) {
    const chunk = invoiceIds.slice(i, i + 90)
    if (chunk.length === 0) continue
    const rows = await client
      .select({
        invoiceId: ledgerTransactions.sourceId,
        credit: sql<number>`cast(sum(${ledgerEntries.creditKobo}) as integer)`,
      })
      .from(ledgerEntries)
      .innerJoin(ledgerTransactions, eq(ledgerEntries.transactionId, ledgerTransactions.id))
      .where(
        and(
          eq(ledgerTransactions.sourceType, 'invoice_adjustment'),
          inArray(ledgerTransactions.sourceId, chunk),
          eq(ledgerEntries.accountId, LEDGER.receivable),
        ),
      )
      .groupBy(ledgerTransactions.sourceId)
    for (const r of rows) if (r.invoiceId) totals.set(r.invoiceId, Number(r.credit) || 0)
  }
  return totals
}

export async function repairLegacyLedger(options: {
  dryRun: boolean
  actorId: string
}): Promise<LedgerRepairResult> {
  const client = await db()
  const now = new Date().toISOString()
  const result: LedgerRepairResult = {
    dryRun: options.dryRun,
    charges: { count: 0, kobo: 0 },
    payments: { count: 0, kobo: 0 },
    voids: { count: 0, kobo: 0 },
  }

  // 1. Missing charges on issued (and later voided) bills.
  const bills = await client
    .select({
      id: studentInvoices.id,
      invoiceNumber: studentInvoices.invoiceNumber,
      status: studentInvoices.status,
      kind: studentInvoices.kind,
      total: studentInvoices.total,
      balance: studentInvoices.balance,
      issueDate: studentInvoices.issueDate,
    })
    .from(studentInvoices)
    .where(sql`${studentInvoices.status} <> 'draft'`)
  const issueKeys = await existingKeys(client, bills.map((b) => `invoice:${b.id}:issue`))
  const unposted = bills.filter((b) => !issueKeys.has(`invoice:${b.id}:issue`) && b.status !== 'void')
  const writeOffs = await postedWriteOffs(client, unposted.map((b) => b.id))
  for (const bill of unposted) {
    const amount = bill.total + (writeOffs.get(bill.id) ?? 0)
    if (amount <= 0) continue
    result.charges.count += 1
    result.charges.kobo += amount
    if (options.dryRun) continue
    const memo = `Invoice ${bill.invoiceNumber} issued (recorded late)`
    const { statements } = journalStatements(client, {
      idempotencyKey: `invoice:${bill.id}:issue`,
      sourceType: 'invoice',
      sourceId: bill.id,
      memo,
      postedById: options.actorId,
      postedAt: bill.issueDate ? new Date(`${bill.issueDate}T12:00:00Z`).toISOString() : now,
      lines: (bill.kind === 'opening_balance' ? openingBalanceJournal : invoiceIssueJournal)(amount, memo),
    })
    await runBatch(client, statements)
  }

  // 2. Missing payment journals.
  const paid = await client
    .select({
      id: payments.id,
      reference: payments.paymentReference,
      status: payments.status,
      amount: payments.amount,
      method: payments.method,
      verifiedAt: payments.verifiedAt,
      paidAt: payments.paidAt,
      verifiedById: payments.verifiedById,
    })
    .from(payments)
    .where(inArray(payments.status, ['verified', 'refunded']))
  const paymentKeys = await existingKeys(client, [
    ...paid.map((p) => `payment:${p.id}:verified`),
    ...paid.filter((p) => p.status === 'refunded').map((p) => `legacy-refund:${p.id}`),
  ])
  for (const p of paid) {
    if (paymentKeys.has(`payment:${p.id}:verified`)) continue
    if (p.status === 'refunded' && !paymentKeys.has(`legacy-refund:${p.id}`)) continue
    result.payments.count += 1
    result.payments.kobo += p.amount
    if (options.dryRun) continue
    const memo = `Payment ${p.reference} (recorded late)`
    const { statements } = journalStatements(client, {
      idempotencyKey: `payment:${p.id}:verified`,
      sourceType: 'payment',
      sourceId: p.id,
      memo,
      postedById: p.verifiedById ?? options.actorId,
      postedAt: p.verifiedAt ?? p.paidAt ?? now,
      lines: paymentJournal(p.amount, p.method, memo),
    })
    await runBatch(client, statements)
  }

  // 3. Void bills whose charge is still standing.
  const voided = bills.filter((b) => b.status === 'void' && issueKeys.has(`invoice:${b.id}:issue`))
  const voidKeys = await existingKeys(client, voided.map((b) => `invoice:${b.id}:void`))
  for (const bill of voided) {
    if (voidKeys.has(`invoice:${bill.id}:void`) || bill.balance <= 0) continue
    result.voids.count += 1
    result.voids.kobo += bill.balance
    if (options.dryRun) continue
    const statements = await invoiceReversalStatements(client, {
      invoiceId: bill.id,
      invoiceNumber: bill.invoiceNumber,
      amountKobo: bill.balance,
      reason: 'void',
      postedById: options.actorId,
      postedAt: now,
    })
    if (statements.length) await runBatch(client, statements)
  }

  return result
}
