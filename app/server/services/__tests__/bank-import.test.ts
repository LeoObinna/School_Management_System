/**
 * Finance controls — bank statement CSV parsing.
 *
 * The parser is pure; these tests cover the header aliases, amount
 * conventions (signed amount vs debit/credit columns, kobo vs naira),
 * quoting, and the row-level validation errors.
 */
import { describe, expect, it } from 'vitest'
import { parseBankStatementCsv } from '../bank-import'

/** Extracts the first `csv` field message from a thrown validation error. */
function csvMessage(run: () => unknown): string {
  try {
    run()
  } catch (error) {
    const thrown = error as {
      data?: { errors?: { csv?: string[] } }
    }
    return thrown.data?.errors?.csv?.[0] ?? ''
  }
  return ''
}

describe('parseBankStatementCsv', () => {
  it('parses a signed amount column in naira', () => {
    const csv = [
      'date,description,amount,reference',
      '2026-11-01,TUITION PAYMENT,150000.50,REF-1',
      '2026-11-02,VENDOR PAYMENT,-25000,REF-2',
    ].join('\n')
    const lines = parseBankStatementCsv(csv)
    expect(lines).toHaveLength(2)
    expect(lines[0]).toMatchObject({
      lineDate: '2026-11-01',
      description: 'TUITION PAYMENT',
      amountKobo: 15_000_050,
      reference: 'REF-1',
    })
    expect(lines[1]?.amountKobo).toBe(-2_500_000)
  })

  it('accepts amount_kobo without scaling', () => {
    const csv = 'date,narration,amount_kobo\n2026-11-01,Fee,123456\n'
    expect(parseBankStatementCsv(csv)[0]?.amountKobo).toBe(123456)
  })

  it('derives the signed amount from debit/credit columns', () => {
    const csv = [
      'transaction_date,details,debit,credit',
      '2026-11-01,Cash deposit,,50000',
      '2026-11-02,Transfer out,20000,',
    ].join('\n')
    const [credit, debit] = parseBankStatementCsv(csv)
    expect(credit?.amountKobo).toBe(5_000_000)
    expect(debit?.amountKobo).toBe(-2_000_000)
  })

  it('handles quoted descriptions with commas and escaped quotes', () => {
    const csv = [
      'date,description,amount',
      '2026-11-01,"Fees, term 1",1000',
      '2026-11-02,"Refund ""special""",-500',
    ].join('\n')
    const lines = parseBankStatementCsv(csv)
    expect(lines[0]?.description).toBe('Fees, term 1')
    expect(lines[1]?.description).toBe('Refund "special"')
  })

  it('rejects a row with an invalid date', () => {
    const csv = 'date,description,amount\n01/11/2026,Fee,100\n'
    expect(csvMessage(() => parseBankStatementCsv(csv))).toMatch(
      /date must be YYYY-MM-DD/,
    )
  })

  it('rejects a zero amount', () => {
    const csv = 'date,description,amount\n2026-11-01,Fee,0\n'
    expect(csvMessage(() => parseBankStatementCsv(csv))).toMatch(/non-zero/)
  })

  it('requires date and description columns', () => {
    expect(csvMessage(() => parseBankStatementCsv('amount\n100\n'))).toMatch(
      /date and description/,
    )
  })

  it('requires an amount or debit/credit columns', () => {
    const csv = 'date,description\n2026-11-01,Fee\n'
    expect(csvMessage(() => parseBankStatementCsv(csv))).toMatch(
      /amount column/,
    )
  })

  it('ignores blank trailing lines and a BOM', () => {
    const csv = '\uFEFFdate,description,amount\n2026-11-01,Fee,100\n\n'
    expect(parseBankStatementCsv(csv)).toHaveLength(1)
  })
})
