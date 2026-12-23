/**
 * Pure finance policy (Phase 5, requirements §19).
 *
 * Everything here is deterministic and database-free so the accounting
 * invariants — balanced journals, ageing buckets, payroll arithmetic,
 * reconciliation differences and discount approval thresholds — are
 * unit-tested directly instead of only through D1.
 *
 * Money is always INTEGER kobo (₦1 = 100 kobo); no float arithmetic.
 */

// ---------------------------------------------------------------------------
// Chart of accounts
// ---------------------------------------------------------------------------

export type ChartAccountType =
  | 'asset'
  | 'liability'
  | 'equity'
  | 'income'
  | 'expense'

export interface ChartAccount {
  /** Deterministic id so posting code needs no lookup query. */
  id: string
  code: string
  name: string
  type: ChartAccountType
}

function account(
  code: string,
  name: string,
  type: ChartAccountType,
): ChartAccount {
  return { id: `ledger-account-${code}`, code, name, type }
}

/**
 * Minimum chart of accounts the Phase 5 postings rely on. Codes are
 * stable; the migration seeds exactly this list and service code refers
 * to {@link LEDGER} instead of querying by name.
 */
export const CHART_OF_ACCOUNTS: readonly ChartAccount[] = [
  account('1000', 'Cash on hand', 'asset'),
  account('1010', 'Bank', 'asset'),
  account('1100', 'Accounts receivable', 'asset'),
  account('2000', 'Accounts payable', 'liability'),
  account('3000', 'Retained surplus', 'equity'),
  account('4000', 'Fee income', 'income'),
  account('4010', 'Other income', 'income'),
  account('5000', 'Discounts and scholarships', 'expense'),
  account('5100', 'Operating expenses', 'expense'),
  account('5200', 'Salaries and wages', 'expense'),
  account('5300', 'Bank charges', 'expense'),
] as const

export const LEDGER = {
  cash: 'ledger-account-1000',
  bank: 'ledger-account-1010',
  receivable: 'ledger-account-1100',
  payable: 'ledger-account-2000',
  surplus: 'ledger-account-3000',
  feeIncome: 'ledger-account-4000',
  otherIncome: 'ledger-account-4010',
  discounts: 'ledger-account-5000',
  operatingExpense: 'ledger-account-5100',
  salaries: 'ledger-account-5200',
  bankCharges: 'ledger-account-5300',
} as const

// ---------------------------------------------------------------------------
// Balanced journals
// ---------------------------------------------------------------------------

export interface LedgerLine {
  accountId: string
  debitKobo: number
  creditKobo: number
  memo?: string | null
}

/** A journal line before balancing, using account ids. */
export type JournalLine = Omit<LedgerLine, 'debitKobo' | 'creditKobo'> & {
  debitKobo?: number
  creditKobo?: number
}

export class UnbalancedJournalError extends Error {}

/**
 * Validates a journal: every line is a non-negative integer kobo amount
 * with exactly one non-zero side, and total debits equal total credits.
 * Returns the normalised lines ready for insertion.
 */
export function balancedJournal(lines: readonly JournalLine[]): LedgerLine[] {
  if (lines.length < 2) {
    throw new UnbalancedJournalError('A journal needs at least two lines.')
  }
  const normalised = lines.map((line) => {
    const debitKobo = line.debitKobo ?? 0
    const creditKobo = line.creditKobo ?? 0
    if (!Number.isInteger(debitKobo) || !Number.isInteger(creditKobo)) {
      throw new UnbalancedJournalError('Journal amounts must be integer kobo.')
    }
    if (debitKobo < 0 || creditKobo < 0) {
      throw new UnbalancedJournalError('Journal amounts cannot be negative.')
    }
    if ((debitKobo > 0) === (creditKobo > 0)) {
      throw new UnbalancedJournalError(
        'Each journal line must have exactly one of debit or credit.',
      )
    }
    return {
      accountId: line.accountId,
      debitKobo,
      creditKobo,
      memo: line.memo ?? null,
    }
  })
  const debits = normalised.reduce((sum, line) => sum + line.debitKobo, 0)
  const credits = normalised.reduce((sum, line) => sum + line.creditKobo, 0)
  if (debits !== credits) {
    throw new UnbalancedJournalError(
      `Journal is unbalanced: debit ${debits} kobo vs credit ${credits} kobo.`,
    )
  }
  return normalised
}

function money(amountKobo: number): number {
  if (!Number.isInteger(amountKobo) || amountKobo <= 0) {
    throw new UnbalancedJournalError('Journal amount must be positive kobo.')
  }
  return amountKobo
}

/** Cash-like account for a payment method (cash drawer vs bank). */
export function settlementAccount(
  method: string | null | undefined,
): string {
  return method === 'cash' ? LEDGER.cash : LEDGER.bank
}

/** Invoice issued: receivable up, fee income up. */
export function invoiceIssueJournal(
  totalKobo: number,
  memo?: string,
): LedgerLine[] {
  const amount = money(totalKobo)
  return balancedJournal([
    { accountId: LEDGER.receivable, debitKobo: amount, memo },
    { accountId: LEDGER.feeIncome, creditKobo: amount, memo },
  ])
}

/**
 * Opening balance issued: receivable up against retained surplus. The
 * debt was earned before the system started, so it is not this term's
 * fee income.
 */
export function openingBalanceJournal(
  totalKobo: number,
  memo?: string,
): LedgerLine[] {
  const amount = money(totalKobo)
  return balancedJournal([
    { accountId: LEDGER.receivable, debitKobo: amount, memo },
    { accountId: LEDGER.surplus, creditKobo: amount, memo },
  ])
}

/**
 * Issued invoice voided (or an import undone): the receivable comes off
 * against the account the issue credited.
 */
export function invoiceReversalJournal(
  amountKobo: number,
  creditedAccountId: string,
  memo?: string,
): LedgerLine[] {
  const amount = money(amountKobo)
  return balancedJournal([
    { accountId: creditedAccountId, debitKobo: amount, memo },
    { accountId: LEDGER.receivable, creditKobo: amount, memo },
  ])
}

/** Verified payment: cash/bank up, receivable down. */
export function paymentJournal(
  amountKobo: number,
  method: string | null | undefined,
  memo?: string,
): LedgerLine[] {
  const amount = money(amountKobo)
  return balancedJournal([
    {
      accountId: settlementAccount(method),
      debitKobo: amount,
      memo,
    },
    { accountId: LEDGER.receivable, creditKobo: amount, memo },
  ])
}

/** Refund: receivable restored, cash/bank down. */
export function refundJournal(
  amountKobo: number,
  method: string | null | undefined,
  memo?: string,
): LedgerLine[] {
  const amount = money(amountKobo)
  return balancedJournal([
    { accountId: LEDGER.receivable, debitKobo: amount, memo },
    {
      accountId: settlementAccount(method),
      creditKobo: amount,
      memo,
    },
  ])
}

/** Invoice write-off / correction: discount expense up, receivable down. */
export function invoiceAdjustmentJournal(
  amountKobo: number,
  memo?: string,
): LedgerLine[] {
  const amount = money(amountKobo)
  return balancedJournal([
    { accountId: LEDGER.discounts, debitKobo: amount, memo },
    { accountId: LEDGER.receivable, creditKobo: amount, memo },
  ])
}

/** Paid vendor expense: operating expense up, bank down. */
export function expenseJournal(
  amountKobo: number,
  method: string | null | undefined,
  memo?: string,
): LedgerLine[] {
  const amount = money(amountKobo)
  return balancedJournal([
    { accountId: LEDGER.operatingExpense, debitKobo: amount, memo },
    { accountId: settlementAccount(method), creditKobo: amount, memo },
  ])
}

/**
 * Paid payroll run. The full salary cost (gross) is the expense; staff
 * take-home pay (net) leaves cash or bank; anything deducted from pay
 * (loans, cooperative, tax) is held as owed to whoever it is due to.
 * Earlier only the net was recorded, so salary cost was understated and
 * deductions vanished from the books (security audit, December 2026).
 */
export function payrollJournal(
  netKobo: number,
  method: string | null | undefined,
  memo?: string,
  deductionsKobo = 0,
): LedgerLine[] {
  if (!Number.isInteger(deductionsKobo) || deductionsKobo < 0) {
    throw new Error('Payroll deductions must be non-negative integer kobo.')
  }
  const gross = money(netKobo + deductionsKobo)
  const lines: JournalLine[] = [{ accountId: LEDGER.salaries, debitKobo: gross, memo }]
  if (netKobo > 0) {
    lines.push({ accountId: settlementAccount(method), creditKobo: netKobo, memo })
  }
  if (deductionsKobo > 0) {
    lines.push({
      accountId: LEDGER.payable,
      creditKobo: deductionsKobo,
      memo: memo ? `${memo}: deductions withheld from pay` : 'Deductions withheld from pay',
    })
  }
  return balancedJournal(lines)
}

/** Trial-balance totals from stored entries. */
export function trialBalance(
  entries: readonly { debitKobo: number; creditKobo: number }[],
): { debitKobo: number; creditKobo: number; balanced: boolean } {
  const debitKobo = entries.reduce((sum, e) => sum + e.debitKobo, 0)
  const creditKobo = entries.reduce((sum, e) => sum + e.creditKobo, 0)
  return { debitKobo, creditKobo, balanced: debitKobo === creditKobo }
}

/**
 * Account balance in the account's natural direction: assets and
 * expenses increase on the debit side; liabilities, equity and income
 * increase on the credit side.
 */
export function accountBalance(
  type: ChartAccountType,
  entries: readonly { debitKobo: number; creditKobo: number }[],
): number {
  const debit = entries.reduce((sum, e) => sum + e.debitKobo, 0)
  const credit = entries.reduce((sum, e) => sum + e.creditKobo, 0)
  return type === 'asset' || type === 'expense' ? debit - credit : credit - debit
}

// ---------------------------------------------------------------------------
// Debtors ageing (requirements §19)
// ---------------------------------------------------------------------------

export const AGEING_BUCKETS = [
  'current',
  '1_30',
  '31_60',
  '61_90',
  '90_plus',
] as const

export type AgeingBucketKey = (typeof AGEING_BUCKETS)[number]

const DAY_MS = 24 * 60 * 60 * 1000

function toUtcDay(value: string): number {
  const [year, month, day] = value.slice(0, 10).split('-').map(Number)
  return Date.UTC(year ?? 0, (month ?? 1) - 1, day ?? 1)
}

/**
 * Bucket an outstanding invoice by how long it has been due. An invoice
 * that is not yet due (or has no due date) is `current`.
 */
export function ageingBucket(
  dueDate: string | null,
  asOf: string,
): AgeingBucketKey {
  if (!dueDate) return 'current'
  const days = Math.floor((toUtcDay(asOf) - toUtcDay(dueDate)) / DAY_MS)
  if (days <= 0) return 'current'
  if (days <= 30) return '1_30'
  if (days <= 60) return '31_60'
  if (days <= 90) return '61_90'
  return '90_plus'
}

export interface AgeingRow {
  dueDate: string | null
  balanceKobo: number
}

/** Totals per bucket plus the grand total for reporting. */
export function ageingReport(
  rows: readonly AgeingRow[],
  asOf: string,
): { buckets: Record<AgeingBucketKey, number>; totalKobo: number } {
  const buckets: Record<AgeingBucketKey, number> = {
    current: 0,
    '1_30': 0,
    '31_60': 0,
    '61_90': 0,
    '90_plus': 0,
  }
  let totalKobo = 0
  for (const row of rows) {
    if (row.balanceKobo <= 0) continue
    buckets[ageingBucket(row.dueDate, asOf)] += row.balanceKobo
    totalKobo += row.balanceKobo
  }
  return { buckets, totalKobo }
}

// ---------------------------------------------------------------------------
// Payroll arithmetic (monthly runs + payslips; no statutory tables)
// ---------------------------------------------------------------------------

export interface PayrollItemInput {
  baseKobo: number
  allowancesKobo?: number
  deductionsKobo?: number
}

export interface PayrollItemTotals {
  baseKobo: number
  allowancesKobo: number
  deductionsKobo: number
  grossKobo: number
  netKobo: number
}

/**
 * Gross = base + allowances; net = gross − deductions. Deductions can
 * never exceed gross (a negative net would silently create a debt).
 */
export function computePayrollItem(input: PayrollItemInput): PayrollItemTotals {
  const baseKobo = input.baseKobo
  const allowancesKobo = input.allowancesKobo ?? 0
  const deductionsKobo = input.deductionsKobo ?? 0
  for (const value of [baseKobo, allowancesKobo, deductionsKobo]) {
    if (!Number.isInteger(value) || value < 0) {
      throw new Error('Payroll amounts must be non-negative integer kobo.')
    }
  }
  const grossKobo = baseKobo + allowancesKobo
  if (deductionsKobo > grossKobo) {
    throw new Error('Deductions cannot exceed gross pay.')
  }
  return {
    baseKobo,
    allowancesKobo,
    deductionsKobo,
    grossKobo,
    netKobo: grossKobo - deductionsKobo,
  }
}

/** Sums item totals for the run header. */
export function summarisePayroll(
  items: readonly PayrollItemTotals[],
): { grossKobo: number; deductionsKobo: number; netKobo: number } {
  return items.reduce(
    (acc, item) => ({
      grossKobo: acc.grossKobo + item.grossKobo,
      deductionsKobo: acc.deductionsKobo + item.deductionsKobo,
      netKobo: acc.netKobo + item.netKobo,
    }),
    { grossKobo: 0, deductionsKobo: 0, netKobo: 0 },
  )
}

/** `YYYY-MM` payroll period for a date; used for duplicate-run checks. */
export function payrollPeriod(isoDate: string): string {
  const value = isoDate.slice(0, 7)
  if (!/^\d{4}-\d{2}$/.test(value)) {
    throw new Error('Expected an ISO date to derive the payroll period.')
  }
  return value
}

// ---------------------------------------------------------------------------
// Manual bank reconciliation
// ---------------------------------------------------------------------------

export interface StatementLineSummary {
  amountKobo: number
  status: 'unmatched' | 'matched' | 'ignored'
}

export interface ReconciliationResult {
  matchedInKobo: number
  matchedOutKobo: number
  unmatchedCount: number
  /** Opening + all matched movements; compare with the bank's closing. */
  expectedClosingKobo: number
  /** Bank closing − expected closing (0 means the period reconciles). */
  differenceKobo: number
  reconciled: boolean
}

/**
 * Manual reconciliation maths for a closed/open statement. Only
 * `matched` lines move the expected balance; unmatched lines are the
 * accountant's outstanding work and explain the difference.
 */
export function reconcileStatement(input: {
  openingBalanceKobo: number
  closingBalanceKobo: number
  lines: readonly StatementLineSummary[]
}): ReconciliationResult {
  let matchedInKobo = 0
  let matchedOutKobo = 0
  let unmatchedCount = 0
  for (const line of input.lines) {
    if (line.status === 'unmatched') unmatchedCount += 1
    if (line.status !== 'matched') continue
    if (line.amountKobo >= 0) matchedInKobo += line.amountKobo
    else matchedOutKobo += Math.abs(line.amountKobo)
  }
  const expectedClosingKobo =
    input.openingBalanceKobo + matchedInKobo - matchedOutKobo
  const differenceKobo = input.closingBalanceKobo - expectedClosingKobo
  return {
    matchedInKobo,
    matchedOutKobo,
    unmatchedCount,
    expectedClosingKobo,
    differenceKobo,
    reconciled: differenceKobo === 0,
  }
}

// ---------------------------------------------------------------------------
// Discount approval threshold (maker-checker on the shared service)
// ---------------------------------------------------------------------------

/** Half of a session's fees in basis points (50%). */
export const DISCOUNT_APPROVAL_PERCENT_BP = 5_000

/**
 * Discounts at or above 50%, or fixed discounts above the dual-approval
 * kobo threshold, need the owner's sign-off. Pure so the route can
 * decide whether to create an approval request before persisting.
 */
export function discountRequiresApproval(input: {
  amountKobo?: number | null
  percentBasisPoints?: number | null
  thresholdKobo: number
}): boolean {
  if (input.percentBasisPoints != null) {
    return input.percentBasisPoints >= DISCOUNT_APPROVAL_PERCENT_BP
  }
  if (input.amountKobo != null) {
    return input.amountKobo > input.thresholdKobo
  }
  return false
}
