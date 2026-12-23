/**
 * Books correction preview (workflow audit, December 2026). The database
 * is a FIFO mock: each select resolves the next queued result, in the
 * order the service queries.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'

let resultQueue: unknown[][] = []

vi.mock('../../utils/db', () => {
  const chainable = () => {
    const resolve = () => Promise.resolve(resultQueue.shift() ?? [])
    const chain: Record<string, unknown> = {}
    for (const m of ['from', 'where', 'innerJoin', 'leftJoin', 'groupBy', 'orderBy', 'limit']) {
      chain[m] = () => chain
    }
    chain.then = (ok: unknown, bad: unknown) => resolve().then(ok as never, bad as never)
    return chain
  }
  return { db: { select: vi.fn().mockImplementation(() => chainable()) } }
})

import { repairLegacyLedger } from '../ledger-repair'

const bill = (id: string, status: string, total: number, balance = total) => ({
  id,
  invoiceNumber: `INV-${id}`,
  status,
  kind: 'term_fees',
  total,
  balance,
  issueDate: '2026-09-15',
})

beforeEach(() => {
  resultQueue = []
})

describe('repairLegacyLedger preview', () => {
  it('counts missing charges, payments and void reversals without writing', async () => {
    resultQueue = [
      // 1. bills (not drafts)
      [bill('a', 'issued', 100_000), bill('b', 'paid', 50_000), bill('v', 'void', 0, 70_000)],
      // issue journals that exist: b and the voided bill
      [{ key: 'invoice:b:issue' }, { key: 'invoice:v:issue' }],
      // write-offs already in the books for unposted bill a
      [{ invoiceId: 'a', credit: 20_000 }],
      // 2. confirmed and refunded payments
      [
        { id: 'p1', reference: 'PAY-1', status: 'verified', amount: 30_000, method: 'cash', verifiedAt: null, paidAt: null, verifiedById: null },
        { id: 'p2', reference: 'PAY-2', status: 'verified', amount: 5_000, method: 'cash', verifiedAt: null, paidAt: null, verifiedById: null },
        { id: 'p3', reference: 'PAY-3', status: 'refunded', amount: 9_000, method: 'cash', verifiedAt: null, paidAt: null, verifiedById: null },
      ],
      // payment journals that exist: p2 only (p3 has no refund journal either)
      [{ key: 'payment:p2:verified' }],
      // 3. void reversal keys for v: none
      [],
    ]
    const result = await repairLegacyLedger({ dryRun: true, actorId: 'owner' })
    expect(result).toEqual({
      dryRun: true,
      // bill a: current total plus the write-off already booked
      charges: { count: 1, kobo: 120_000 },
      // p1 only: p2 is booked, p3 was refunded with no refund journal
      payments: { count: 1, kobo: 30_000 },
      voids: { count: 1, kobo: 70_000 },
    })
    expect(resultQueue).toEqual([])
  })
})
