/**
 * Phase 5 gate — posting shape, idempotency and separation of duties.
 *
 * These assertions protect the parts of the finance flow that are not
 * pure arithmetic: a journal must emit one transaction plus its lines
 * with a stable idempotency key, the payroll period must be unique at
 * the schema level, and the shared approval policy must keep the maker
 * and the checker apart.
 */
import { describe, expect, it } from 'vitest'
import { getTableConfig } from 'drizzle-orm/sqlite-core'
import { journalStatements } from '../ledger'
import {
  REFUND_APPROVAL_THRESHOLD_KOBO,
  refundRequiresApproval,
} from '../refunds'
import { evaluateApprovalDecision } from '../../utils/approvals/policy'
import type { SmsDb } from '../../utils/pagination'
import {
  ledgerTransactions,
  payrollRuns,
  paymentRefunds,
} from '../../../database/schema'
import { paymentJournal } from '../../../shared/utils/ledger-policy'

interface FakeStatement {
  __values: Record<string, unknown>
}

interface IndexedColumnLike {
  name?: string
  keyPath?: string[]
}

/** Unique-index column names for a drizzle table config. */
function indexColumns(
  config: ReturnType<typeof getTableConfig>,
  name: string,
): { unique: boolean; columns: string } {
  const index = config.indexes.find(
    (candidate) => candidate.config.name === name,
  )
  const columns = (index?.config.columns ?? [])
    .map((column) => {
      const value = column as IndexedColumnLike
      return value.name ?? value.keyPath?.join('.') ?? ''
    })
    .join(',')
  return { unique: index?.config.unique === true, columns }
}

function fakeClient() {
  return {
    insert: () => ({
      values: (values: Record<string, unknown>) => ({ __values: values }),
    }),
  } as unknown as SmsDb
}

describe('journalStatements (atomic posting shape)', () => {
  it('emits one transaction row plus one row per line', () => {
    const client = fakeClient()
    const { statements, context } = journalStatements(client, {
      idempotencyKey: 'payment:abc:verified',
      sourceType: 'payment',
      sourceId: 'abc',
      memo: 'Payment P-1 verified',
      postedById: 'user-1',
      postedAt: '2026-03-01T00:00:00.000Z',
      lines: paymentJournal(120_000, 'cash'),
    })

    expect(statements).toHaveLength(3)
    const [transaction, ...entries] = statements as unknown as FakeStatement[]
    expect(transaction!.__values).toMatchObject({
      id: context.transactionId,
      idempotencyKey: 'payment:abc:verified',
      sourceType: 'payment',
      sourceId: 'abc',
      postedAt: '2026-03-01T00:00:00.000Z',
      postedById: 'user-1',
    })
    for (const entry of entries) {
      expect(entry.__values.transactionId).toBe(context.transactionId)
      expect(entry.__values.createdAt).toBe('2026-03-01T00:00:00.000Z')
    }
    const debit = entries.reduce(
      (sum, entry) => sum + Number(entry.__values.debitKobo ?? 0),
      0,
    )
    const credit = entries.reduce(
      (sum, entry) => sum + Number(entry.__values.creditKobo ?? 0),
      0,
    )
    expect(debit).toBe(credit)
    expect(debit).toBe(120_000)
  })

  it('keeps the idempotency key stable while transaction ids differ', () => {
    const first = journalStatements(fakeClient(), {
      idempotencyKey: 'refund:r-1',
      sourceType: 'refund',
      sourceId: 'r-1',
      lines: paymentJournal(1_000, 'cash'),
    })
    const second = journalStatements(fakeClient(), {
      idempotencyKey: 'refund:r-1',
      sourceType: 'refund',
      sourceId: 'r-1',
      lines: paymentJournal(1_000, 'cash'),
    })
    expect(first.context.transactionId).not.toBe(second.context.transactionId)
    const firstTransaction = (first.statements as unknown as FakeStatement[])[0]!
    const secondTransaction = (second.statements as unknown as FakeStatement[])[0]!
    expect(firstTransaction.__values.idempotencyKey).toBe(
      secondTransaction.__values.idempotencyKey,
    )
  })

  it('declares the journal key as unique', () => {
    const keyIndex = indexColumns(
      getTableConfig(ledgerTransactions),
      'ledger_transactions_key_idx',
    )
    expect(keyIndex.unique).toBe(true)
    expect(keyIndex.columns).toContain('idempotency_key')
  })

  it('declares the payroll period as unique (duplicate run rejection)', () => {
    const periodIndex = indexColumns(
      getTableConfig(payrollRuns),
      'payroll_runs_period_idx',
    )
    expect(periodIndex.unique).toBe(true)
    expect(periodIndex.columns).toContain('period_month')
  })

  it('records the refund approval link on the refund row schema', () => {
    const config = getTableConfig(paymentRefunds)
    const columns = config.columns.map((column) => column.name)
    expect(columns).toContain('approval_request_id')
    expect(columns).toContain('processed_at')
  })
})

describe('refund approval threshold', () => {
  it('auto-processes at or below the threshold', () => {
    expect(refundRequiresApproval(1)).toBe(false)
    expect(refundRequiresApproval(REFUND_APPROVAL_THRESHOLD_KOBO)).toBe(false)
  })

  it('requires owner sign-off above the threshold', () => {
    expect(refundRequiresApproval(REFUND_APPROVAL_THRESHOLD_KOBO + 1)).toBe(
      true,
    )
  })
})

describe('separation of duties (shared approval policy)', () => {
  const request = {
    id: 'request-1',
    status: 'pending' as const,
    requestedBy: 'accountant-user',
  }
  const steps = [
    {
      id: 'step-1',
      sequence: 1,
      requiredRoleSlug: 'owner',
      status: 'pending' as const,
    },
  ]

  it('lets the owner approve an accountant expense', () => {
    const outcome = evaluateApprovalDecision(request, steps, {
      actorUserId: 'owner-user',
      actorRoleSlugs: ['owner'],
      decision: 'approve',
    })
    expect(outcome).toMatchObject({
      ok: true,
      stepStatus: 'approved',
      requestStatus: 'approved',
    })
  })

  it('refuses self-approval by the requester', () => {
    const outcome = evaluateApprovalDecision(request, steps, {
      actorUserId: 'accountant-user',
      actorRoleSlugs: ['owner'],
      decision: 'approve',
    })
    expect(outcome).toMatchObject({ ok: false, code: 'self_approval' })
  })

  it('refuses an actor without the required role', () => {
    const outcome = evaluateApprovalDecision(request, steps, {
      actorUserId: 'teacher-user',
      actorRoleSlugs: ['teacher'],
      decision: 'approve',
    })
    expect(outcome).toMatchObject({ ok: false, code: 'wrong_role' })
  })

  it('skips later steps when a request is rejected', () => {
    const outcome = evaluateApprovalDecision(
      request,
      [
        ...steps,
        {
          id: 'step-2',
          sequence: 2,
          requiredRoleSlug: 'owner',
          status: 'pending' as const,
        },
      ],
      {
        actorUserId: 'owner-user',
        actorRoleSlugs: ['owner'],
        decision: 'reject',
      },
    )
    expect(outcome).toMatchObject({
      ok: true,
      requestStatus: 'rejected',
      skippedStepIds: ['step-2'],
    })
  })

  it('refuses a decision on an already completed request', () => {
    const outcome = evaluateApprovalDecision(
      { ...request, status: 'approved' },
      steps,
      {
        actorUserId: 'owner-user',
        actorRoleSlugs: ['owner'],
        decision: 'approve',
      },
    )
    expect(outcome).toMatchObject({ ok: false, code: 'not_pending' })
  })
})
