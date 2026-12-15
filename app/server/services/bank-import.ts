/**
 * Bank statement CSV import (Finance controls).
 *
 * Parses a simple statement export, de-duplicates lines already recorded
 * on the statement, inserts the rest, then auto-matches by exact amount
 * and reference where unambiguous. Anything ambiguous stays unmatched
 * for the accountant to review — the importer never guesses.
 */
import { and, eq, sql } from 'drizzle-orm'
import {
  bankReconciliations,
  bankStatementLines,
  bankStatements,
  expenses,
  payments,
} from '../../database/schema'
import { smsConflict, smsFieldError, smsNotFound } from '../utils/http-errors'
import { runBatch, type D1BatchItem, type SmsDb } from '../utils/pagination'

async function db(): Promise<SmsDb> {
  return (await import('../utils/db')).db
}

export interface ParsedBankLine {
  lineDate: string
  description: string
  amountKobo: number
  reference: string | null
}

export interface BankImportResult {
  parsed: number
  imported: number
  skippedDuplicates: number
  autoMatched: number
  unmatched: number
}

function splitCsvRow(row: string): string[] {
  const cells: string[] = []
  let value = ''
  let quoted = false
  for (let i = 0; i < row.length; i += 1) {
    const char = row[i]
    if (quoted) {
      if (char === '"' && row[i + 1] === '"') {
        value += '"'
        i += 1
      } else if (char === '"') {
        quoted = false
      } else {
        value += char
      }
    } else if (char === '"') {
      quoted = true
    } else if (char === ',') {
      cells.push(value.trim())
      value = ''
    } else {
      value += char
    }
  }
  cells.push(value.trim())
  return cells
}

function headerIndex(headers: string[], names: string[]): number {
  return headers.findIndex((header) => names.includes(header))
}

/** Parses the CSV header and rows; throws a field error with the row number. */
export function parseBankStatementCsv(csv: string): ParsedBankLine[] {
  const rows = csv
    .replace(/^\uFEFF/, '')
    .split(/\r?\n/)
    .filter((row) => row.trim().length > 0)
  if (rows.length < 2) {
    throw smsFieldError('csv', 'The CSV needs a header and at least one row.')
  }
  const headers = splitCsvRow(rows[0]!).map((header) => header.toLowerCase())
  const dateIndex = headerIndex(headers, [
    'date',
    'line_date',
    'transaction_date',
    'value_date',
  ])
  const descriptionIndex = headerIndex(headers, [
    'description',
    'narration',
    'details',
    'memo',
  ])
  const amountIndex = headerIndex(headers, ['amount', 'amount_kobo'])
  const debitIndex = headerIndex(headers, ['debit', 'withdrawal'])
  const creditIndex = headerIndex(headers, ['credit', 'deposit'])
  const referenceIndex = headerIndex(headers, [
    'reference',
    'ref',
    'transaction_reference',
  ])
  if (dateIndex < 0 || descriptionIndex < 0) {
    throw smsFieldError(
      'csv',
      'The CSV needs date and description columns.',
    )
  }
  if (amountIndex < 0 && debitIndex < 0 && creditIndex < 0) {
    throw smsFieldError(
      'csv',
      'The CSV needs an amount column or debit/credit columns.',
    )
  }

  const lines: ParsedBankLine[] = []
  for (let index = 1; index < rows.length; index += 1) {
    const cells = splitCsvRow(rows[index]!)
    const rawDate = cells[dateIndex] ?? ''
    if (!/^\d{4}-\d{2}-\d{2}$/.test(rawDate)) {
      throw smsFieldError('csv', `Row ${index + 1}: date must be YYYY-MM-DD.`)
    }
    const description = (cells[descriptionIndex] ?? '').trim()
    if (!description) {
      throw smsFieldError('csv', `Row ${index + 1}: description is required.`)
    }

    let amountKobo = 0
    if (amountIndex >= 0) {
      const raw = Number((cells[amountIndex] ?? '').replace(/,/g, ''))
      if (!Number.isFinite(raw) || raw === 0) {
        throw smsFieldError('csv', `Row ${index + 1}: amount must be non-zero.`)
      }
      amountKobo =
        headers[amountIndex] === 'amount_kobo'
          ? Math.round(raw)
          : Math.round(raw * 100)
    } else {
      const debit = Number((cells[debitIndex] ?? '').replace(/,/g, '')) || 0
      const credit = Number((cells[creditIndex] ?? '').replace(/,/g, '')) || 0
      amountKobo = Math.round((credit - debit) * 100)
      if (amountKobo === 0) {
        throw smsFieldError(
          'csv',
          `Row ${index + 1}: debit or credit is required.`,
        )
      }
    }

    lines.push({
      lineDate: rawDate,
      description,
      amountKobo,
      reference:
        referenceIndex >= 0 && cells[referenceIndex]
          ? cells[referenceIndex]!
          : null,
    })
  }
  return lines
}

function normalizeReference(value: string | null | undefined): string {
  return (value ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '')
}

/**
 * Matches unmatched lines to verified payments (money in) or paid
 * expenses (money out). A line is matched only when the reference is
 * exact, or when exactly one candidate has the same amount.
 */
async function autoMatch(
  client: SmsDb,
  statementId: string,
  actorUserId: string,
): Promise<number> {
  const unmatched = await client
    .select()
    .from(bankStatementLines)
    .where(
      and(
        eq(bankStatementLines.statementId, statementId),
        eq(bankStatementLines.status, 'unmatched'),
      ),
    )
  if (unmatched.length === 0) return 0

  const [paymentRows, expenseRows, matchedRows] = await Promise.all([
    client
      .select({
        id: payments.id,
        amount: payments.amount,
        reference: payments.paymentReference,
        providerReference: payments.providerReference,
      })
      .from(payments)
      .where(eq(payments.status, 'verified'))
      .limit(2000),
    client
      .select({
        id: expenses.id,
        amountKobo: expenses.amountKobo,
        reference: expenses.paymentReference,
      })
      .from(expenses)
      .where(eq(expenses.status, 'paid'))
      .limit(2000),
    client
      .select({
        paymentId: bankStatementLines.matchedPaymentId,
        expenseId: bankStatementLines.matchedExpenseId,
      })
      .from(bankStatementLines)
      .where(
        sql`${bankStatementLines.matchedPaymentId} is not null or ${bankStatementLines.matchedExpenseId} is not null`,
      ),
  ])
  const usedPayments = new Set(
    matchedRows.map((row) => row.paymentId).filter(Boolean) as string[],
  )
  const usedExpenses = new Set(
    matchedRows.map((row) => row.expenseId).filter(Boolean) as string[],
  )

  const now = new Date().toISOString()
  const statements: D1BatchItem[] = []
  let matched = 0

  for (const line of unmatched) {
    const reference = normalizeReference(line.reference)
    let paymentId: string | null = null
    let expenseId: string | null = null

    if (line.amountKobo > 0) {
      const candidates = paymentRows.filter(
        (row) => row.amount === line.amountKobo && !usedPayments.has(row.id),
      )
      const chosen =
        (reference &&
          candidates.find(
            (row) =>
              normalizeReference(row.reference) === reference ||
              normalizeReference(row.providerReference) === reference,
          )) ||
        (candidates.length === 1 ? candidates[0] : null)
      if (chosen) {
        paymentId = chosen.id
        usedPayments.add(chosen.id)
      }
    } else {
      const candidates = expenseRows.filter(
        (row) => row.amountKobo === -line.amountKobo && !usedExpenses.has(row.id),
      )
      const chosen =
        (reference &&
          candidates.find(
            (row) => normalizeReference(row.reference) === reference,
          )) ||
        (candidates.length === 1 ? candidates[0] : null)
      if (chosen) {
        expenseId = chosen.id
        usedExpenses.add(chosen.id)
      }
    }

    if (!paymentId && !expenseId) continue
    matched += 1
    statements.push(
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
        .where(eq(bankStatementLines.id, line.id)),
      client.insert(bankReconciliations).values({
        statementId,
        statementLineId: line.id,
        paymentId,
        expenseId,
        amountKobo: Math.abs(line.amountKobo),
        matchedById: actorUserId,
        matchedAt: now,
        createdAt: now,
      }),
    )
  }

  if (statements.length > 0) await runBatch(client, statements)
  return matched
}

export async function importBankStatementCsv(
  statementId: string,
  csv: string,
  actorUserId: string,
): Promise<BankImportResult> {
  const client = await db()
  const [statement] = await client
    .select({ id: bankStatements.id, status: bankStatements.status })
    .from(bankStatements)
    .where(eq(bankStatements.id, statementId))
    .limit(1)
  if (!statement) throw smsNotFound('Bank statement not found.')
  if (statement.status === 'closed') {
    throw smsConflict('This statement period is closed; no lines can be imported.')
  }

  const parsed = parseBankStatementCsv(csv)
  if (parsed.length > 1000) {
    throw smsFieldError('csv', 'Import at most 1,000 lines per file.')
  }

  const existing = await client
    .select({
      lineDate: bankStatementLines.lineDate,
      description: bankStatementLines.description,
      amountKobo: bankStatementLines.amountKobo,
      reference: bankStatementLines.reference,
    })
    .from(bankStatementLines)
    .where(eq(bankStatementLines.statementId, statementId))
  const existingKeys = new Set(
    existing.map(
      (line) =>
        `${line.lineDate}|${line.amountKobo}|${normalizeReference(line.reference)}|${line.description}`,
    ),
  )

  const now = new Date().toISOString()
  const rows: Array<typeof bankStatementLines.$inferInsert> = []
  for (const line of parsed) {
    const key = `${line.lineDate}|${line.amountKobo}|${normalizeReference(line.reference)}|${line.description}`
    if (existingKeys.has(key)) continue
    existingKeys.add(key)
    rows.push({
      id: crypto.randomUUID(),
      statementId,
      lineDate: line.lineDate,
      description: line.description,
      amountKobo: line.amountKobo,
      reference: line.reference,
      status: 'unmatched',
      matchedPaymentId: null,
      matchedExpenseId: null,
      matchedAt: null,
      matchedById: null,
      createdAt: now,
      updatedAt: now,
    })
  }

  for (let i = 0; i < rows.length; i += 50) {
    await client.insert(bankStatementLines).values(rows.slice(i, i + 50))
  }

  const autoMatched = await autoMatch(client, statementId, actorUserId)
  return {
    parsed: parsed.length,
    imported: rows.length,
    skippedDuplicates: parsed.length - rows.length,
    autoMatched,
    unmatched: rows.length - autoMatched,
  }
}
