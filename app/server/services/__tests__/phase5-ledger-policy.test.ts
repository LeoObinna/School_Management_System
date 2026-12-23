/**
 * Phase 5 gate — pure accounting policy.
 *
 * Proves the rules that must never drift: double-entry journals are
 * balanced, ageing buckets hit their exact day boundaries, payroll
 * arithmetic is kobo-exact, manual reconciliation computes the right
 * difference and the discount approval threshold is inclusive/exclusive
 * where documented.
 */
import { describe, expect, it } from 'vitest'
import {
  AGEING_BUCKETS,
  CHART_OF_ACCOUNTS,
  DISCOUNT_APPROVAL_PERCENT_BP,
  LEDGER,
  UnbalancedJournalError,
  accountBalance,
  ageingBucket,
  ageingReport,
  balancedJournal,
  computePayrollItem,
  discountRequiresApproval,
  expenseJournal,
  invoiceAdjustmentJournal,
  invoiceIssueJournal,
  invoiceReversalJournal,
  openingBalanceJournal,
  paymentJournal,
  payrollJournal,
  payrollPeriod,
  reconcileStatement,
  refundJournal,
  summarisePayroll,
  trialBalance,
} from '../../../shared/utils/ledger-policy'

function totals(lines: { debitKobo: number; creditKobo: number }[]) {
  return trialBalance(lines)
}

describe('chart of accounts', () => {
  it('has unique ids/codes and includes every posting account', () => {
    const ids = CHART_OF_ACCOUNTS.map((account) => account.id)
    const codes = CHART_OF_ACCOUNTS.map((account) => account.code)
    expect(new Set(ids).size).toBe(ids.length)
    expect(new Set(codes).size).toBe(codes.length)
    for (const id of Object.values(LEDGER)) {
      expect(ids).toContain(id)
    }
    expect(LEDGER.bank).toBe('ledger-account-1010')
  })
})

describe('balancedJournal', () => {
  it('accepts a balanced two-line journal', () => {
    const lines = balancedJournal([
      { accountId: LEDGER.cash, debitKobo: 1_000 },
      { accountId: LEDGER.receivable, creditKobo: 1_000 },
    ])
    expect(lines).toHaveLength(2)
    expect(totals(lines).balanced).toBe(true)
  })

  it('rejects an unbalanced journal', () => {
    expect(() =>
      balancedJournal([
        { accountId: LEDGER.cash, debitKobo: 1_000 },
        { accountId: LEDGER.receivable, creditKobo: 999 },
      ]),
    ).toThrow(UnbalancedJournalError)
  })

  it('rejects a line with both or neither side set', () => {
    expect(() =>
      balancedJournal([
        { accountId: LEDGER.cash, debitKobo: 10, creditKobo: 10 },
        { accountId: LEDGER.bank, debitKobo: 10 },
      ]),
    ).toThrow(/exactly one/i)
    expect(() =>
      balancedJournal([
        { accountId: LEDGER.cash },
        { accountId: LEDGER.bank, debitKobo: 10 },
      ]),
    ).toThrow(/exactly one/i)
  })

  it('rejects negative and non-integer kobo', () => {
    expect(() =>
      balancedJournal([
        { accountId: LEDGER.cash, debitKobo: -1 },
        { accountId: LEDGER.bank, creditKobo: -1 },
      ]),
    ).toThrow(/negative/i)
    expect(() =>
      balancedJournal([
        { accountId: LEDGER.cash, debitKobo: 1.5 },
        { accountId: LEDGER.bank, creditKobo: 1.5 },
      ]),
    ).toThrow(/integer/i)
  })

  it('requires at least two lines', () => {
    expect(() => balancedJournal([])).toThrow(/two lines/i)
  })
})

describe('business-event journals', () => {
  it('invoice issue debits receivable and credits fee income', () => {
    const lines = invoiceIssueJournal(500_000)
    expect(lines).toEqual([
      expect.objectContaining({ accountId: LEDGER.receivable, debitKobo: 500_000 }),
      expect.objectContaining({ accountId: LEDGER.feeIncome, creditKobo: 500_000 }),
    ])
  })

  it('payment verification settles cash or bank and reduces receivable', () => {
    const cash = paymentJournal(200_000, 'cash')
    expect(cash[0]).toMatchObject({ accountId: LEDGER.cash, debitKobo: 200_000 })
    expect(cash[1]).toMatchObject({ accountId: LEDGER.receivable, creditKobo: 200_000 })

    const transfer = paymentJournal(200_000, 'bank_transfer')
    expect(transfer[0]).toMatchObject({ accountId: LEDGER.bank, debitKobo: 200_000 })
    expect(totals(transfer).balanced).toBe(true)
  })

  it('refunds reverse the cash side and restore the receivable', () => {
    const lines = refundJournal(150_000, 'bank_transfer')
    expect(lines[0]).toMatchObject({ accountId: LEDGER.receivable, debitKobo: 150_000 })
    expect(lines[1]).toMatchObject({ accountId: LEDGER.bank, creditKobo: 150_000 })
  })

  it('a refund restores the receivable of the still-unpaid invoice', () => {
    const entries = [
      ...invoiceIssueJournal(700_000),
      ...paymentJournal(700_000, 'cash'),
      ...refundJournal(700_000, 'cash'),
    ]
    const receivable = accountBalance('asset', [
      ...entries
        .filter((line) => line.accountId === LEDGER.receivable)
        .map((line) => ({
          debitKobo: line.debitKobo,
          creditKobo: line.creditKobo,
        })),
    ])
    expect(receivable).toBe(700_000)
  })

  it('write-offs, expenses and payroll post expense accounts', () => {
    expect(invoiceAdjustmentJournal(50_000)[0]).toMatchObject({
      accountId: LEDGER.discounts,
      debitKobo: 50_000,
    })
    expect(expenseJournal(90_000, 'bank_transfer')[0]).toMatchObject({
      accountId: LEDGER.operatingExpense,
      debitKobo: 90_000,
    })
    expect(payrollJournal(2_000_000, 'bank_transfer')[0]).toMatchObject({
      accountId: LEDGER.salaries,
      debitKobo: 2_000_000,
    })
  })

  it('payroll expenses the full salary and holds deductions as owed', () => {
    const lines = payrollJournal(1_700_000, 'bank_transfer', 'Payroll 2026-12', 300_000)
    expect(lines).toEqual([
      expect.objectContaining({ accountId: LEDGER.salaries, debitKobo: 2_000_000, creditKobo: 0 }),
      expect.objectContaining({ accountId: LEDGER.bank, debitKobo: 0, creditKobo: 1_700_000 }),
      expect.objectContaining({ accountId: LEDGER.payable, debitKobo: 0, creditKobo: 300_000 }),
    ])
  })

  it('rejects non-positive amounts', () => {
    expect(() => invoiceIssueJournal(0)).toThrow(/positive/i)
    expect(() => paymentJournal(-1, 'cash')).toThrow(/positive/i)
  })
})

describe('accountBalance', () => {
  it('uses the natural direction per account class', () => {
    const entries = [{ debitKobo: 500, creditKobo: 100 }]
    expect(accountBalance('asset', entries)).toBe(400)
    expect(accountBalance('expense', entries)).toBe(400)
    expect(accountBalance('liability', entries)).toBe(-400)
    expect(accountBalance('income', entries)).toBe(-400)
  })
})

describe('debtors ageing', () => {
  const asOf = '2026-03-31'

  it('uses exact bucket boundaries', () => {
    expect(ageingBucket(null, asOf)).toBe('current')
    expect(ageingBucket('2026-04-15', asOf)).toBe('current')
    expect(ageingBucket('2026-03-31', asOf)).toBe('current')
    expect(ageingBucket('2026-03-01', asOf)).toBe('1_30')
    expect(ageingBucket('2026-02-28', asOf)).toBe('31_60')
    expect(ageingBucket('2026-01-29', asOf)).toBe('61_90')
    expect(ageingBucket('2025-12-01', asOf)).toBe('90_plus')
  })

  it('sums balances into every bucket', () => {
    const report = ageingReport(
      [
        { dueDate: null, balanceKobo: 10_000 },
        { dueDate: '2026-03-20', balanceKobo: 20_000 },
        { dueDate: '2026-02-20', balanceKobo: 30_000 },
        { dueDate: '2026-01-20', balanceKobo: 40_000 },
        { dueDate: '2025-11-20', balanceKobo: 50_000 },
        { dueDate: '2025-11-20', balanceKobo: 0 },
      ],
      asOf,
    )
    expect(report.buckets).toEqual({
      current: 10_000,
      '1_30': 20_000,
      '31_60': 30_000,
      '61_90': 40_000,
      '90_plus': 50_000,
    })
    expect(report.totalKobo).toBe(150_000)
  })

  it('exposes the canonical bucket order', () => {
    expect([...AGEING_BUCKETS]).toEqual([
      'current',
      '1_30',
      '31_60',
      '61_90',
      '90_plus',
    ])
  })
})

describe('payroll arithmetic', () => {
  it('computes gross and net exactly in kobo', () => {
    expect(
      computePayrollItem({
        baseKobo: 25_000_000,
        allowancesKobo: 2_000_000,
        deductionsKobo: 1_500_050,
      }),
    ).toEqual({
      baseKobo: 25_000_000,
      allowancesKobo: 2_000_000,
      deductionsKobo: 1_500_050,
      grossKobo: 27_000_000,
      netKobo: 25_499_950,
    })
  })

  it('refuses deductions above gross pay', () => {
    expect(() =>
      computePayrollItem({ baseKobo: 10_000, deductionsKobo: 10_001 }),
    ).toThrow(/cannot exceed gross/i)
  })

  it('rejects negative or fractional amounts', () => {
    expect(() => computePayrollItem({ baseKobo: -1 })).toThrow(/non-negative/i)
    expect(() => computePayrollItem({ baseKobo: 1.5 })).toThrow(/integer/i)
  })

  it('summarises a run without drift', () => {
    const totals = summarisePayroll([
      computePayrollItem({ baseKobo: 100, allowancesKobo: 10, deductionsKobo: 5 }),
      computePayrollItem({ baseKobo: 200, allowancesKobo: 0, deductionsKobo: 20 }),
    ])
    expect(totals).toEqual({
      grossKobo: 310,
      deductionsKobo: 25,
      netKobo: 285,
    })
  })

  it('derives the payroll period from a date', () => {
    expect(payrollPeriod('2026-03-15T10:00:00.000Z')).toBe('2026-03')
    expect(() => payrollPeriod('March')).toThrow(/ISO date/i)
  })
})

describe('manual reconciliation', () => {
  it('reconciles when matched movements reach the closing balance', () => {
    const result = reconcileStatement({
      openingBalanceKobo: 100_000,
      closingBalanceKobo: 130_000,
      lines: [
        { amountKobo: 50_000, status: 'matched' },
        { amountKobo: -20_000, status: 'matched' },
      ],
    })
    expect(result).toMatchObject({
      matchedInKobo: 50_000,
      matchedOutKobo: 20_000,
      unmatchedCount: 0,
      expectedClosingKobo: 130_000,
      differenceKobo: 0,
      reconciled: true,
    })
  })

  it('reports the difference and unmatched lines', () => {
    const result = reconcileStatement({
      openingBalanceKobo: 100_000,
      closingBalanceKobo: 130_000,
      lines: [
        { amountKobo: 50_000, status: 'matched' },
        { amountKobo: -20_000, status: 'unmatched' },
      ],
    })
    expect(result.expectedClosingKobo).toBe(150_000)
    expect(result.differenceKobo).toBe(-20_000)
    expect(result.unmatchedCount).toBe(1)
    expect(result.reconciled).toBe(false)
  })
})

describe('discount approval threshold', () => {
  const thresholdKobo = 5_000_000

  it('requires approval at 50% or more', () => {
    expect(
      discountRequiresApproval({
        percentBasisPoints: DISCOUNT_APPROVAL_PERCENT_BP,
        thresholdKobo,
      }),
    ).toBe(true)
    expect(
      discountRequiresApproval({
        percentBasisPoints: DISCOUNT_APPROVAL_PERCENT_BP - 1,
        thresholdKobo,
      }),
    ).toBe(false)
  })

  it('requires approval for fixed amounts above the kobo threshold', () => {
    expect(
      discountRequiresApproval({ amountKobo: thresholdKobo + 1, thresholdKobo }),
    ).toBe(true)
    expect(
      discountRequiresApproval({ amountKobo: thresholdKobo, thresholdKobo }),
    ).toBe(false)
  })

  it('never requires approval when neither value is set', () => {
    expect(discountRequiresApproval({ thresholdKobo })).toBe(false)
  })
})

describe('opening balances and reversals (Phase 4)', () => {
  it('books an opening balance against retained surplus, not fee income', () => {
    const lines = openingBalanceJournal(4_200_000)
    expect(lines).toEqual([
      expect.objectContaining({ accountId: LEDGER.receivable, debitKobo: 4_200_000, creditKobo: 0 }),
      expect.objectContaining({ accountId: LEDGER.surplus, debitKobo: 0, creditKobo: 4_200_000 }),
    ])
    expect(lines.some((l) => l.accountId === LEDGER.feeIncome)).toBe(false)
  })

  it('reverses an issued invoice against the account the issue credited', () => {
    const net = (lines: { accountId: string; debitKobo: number; creditKobo: number }[], id: string) =>
      accountBalance('asset', lines.filter((l) => l.accountId === id))
    const fees = [...invoiceIssueJournal(500_000), ...invoiceReversalJournal(500_000, LEDGER.feeIncome)]
    expect(net(fees, LEDGER.receivable)).toBe(0)
    expect(net(fees, LEDGER.feeIncome)).toBe(0)
    const opening = [...openingBalanceJournal(300_000), ...invoiceReversalJournal(300_000, LEDGER.surplus)]
    expect(net(opening, LEDGER.receivable)).toBe(0)
    expect(net(opening, LEDGER.surplus)).toBe(0)
  })
})
