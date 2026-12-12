/**
 * Pure arithmetic + threshold tests for finance maker-checker flows
 * (requirements §5.4 / §19.5). D1 reads/writes are exercised via API
 * tests; these cover the parts that must never drift: the dual-approval
 * boundary and kobo-exact write-off math.
 */
import { describe, expect, it } from 'vitest'
import {
  DUAL_APPROVAL_THRESHOLD_KOBO,
  computeInvoiceWriteOff,
  invoicePaymentStatus,
  requiresDualApproval,
} from '../finance'

const invoice = {
  subtotal: 100_000,
  discount: 0,
  total: 100_000,
  amountPaid: 20_000,
  balance: 80_000,
}

/** Extracts the field-level message from a smsFieldError. */
function amountError(fn: () => unknown): string {
  try {
    fn()
  } catch (error) {
    const err = error as {
      data?: { errors?: Record<string, string[]> }
    }
    return err.data?.errors?.amount?.[0] ?? ''
  }
  return ''
}

describe('requiresDualApproval', () => {
  it('allows refunds at or below the threshold to complete immediately', () => {
    expect(requiresDualApproval(DUAL_APPROVAL_THRESHOLD_KOBO)).toBe(false)
    expect(requiresDualApproval(1)).toBe(false)
  })

  it('requires a second person above the threshold', () => {
    expect(requiresDualApproval(DUAL_APPROVAL_THRESHOLD_KOBO + 1)).toBe(true)
  })
})

describe('computeInvoiceWriteOff', () => {
  it('moves the adjustment into discount and reduces total/balance', () => {
    expect(computeInvoiceWriteOff(invoice, 30_000)).toEqual({
      discount: 30_000,
      total: 70_000,
      balance: 50_000,
      status: 'partially_paid',
    })
  })

  it('marks the invoice paid when the balance reaches zero', () => {
    expect(computeInvoiceWriteOff(invoice, 80_000)).toEqual({
      discount: 80_000,
      total: 20_000,
      balance: 0,
      status: 'paid',
    })
  })

  it('never writes off more than the outstanding balance', () => {
    expect(amountError(() => computeInvoiceWriteOff(invoice, 80_001))).toMatch(
      /outstanding balance/i,
    )
  })

  it('rejects non-positive amounts', () => {
    expect(amountError(() => computeInvoiceWriteOff(invoice, 0))).toMatch(
      /positive/i,
    )
  })

  it('never reduces the total below what has already been paid', () => {
    // Balance says 80k but amountPaid is 20k on a 100k total; writing
    // off 90k would leave a total smaller than the payments received.
    expect(
      amountError(() =>
        computeInvoiceWriteOff({ ...invoice, balance: 95_000 }, 90_000),
      ),
    ).toMatch(/amount already paid/i)
  })
})

describe('invoicePaymentStatus', () => {
  it('derives paid/partially paid/issued from kobo balances', () => {
    expect(invoicePaymentStatus(0, 100)).toBe('paid')
    expect(invoicePaymentStatus(50, 50)).toBe('partially_paid')
    expect(invoicePaymentStatus(100, 0)).toBe('issued')
  })
})
