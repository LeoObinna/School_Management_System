/**
 * Phase 6 gate — HR contract lifecycle.
 *
 * Pure transition policy plus the service's safety guards: only drafts
 * are editable, the drafter cannot approve their own contract, and an
 * active contract cannot be submitted again.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'

let resultQueue: unknown[][] = []
let updatedValues: Array<Record<string, unknown>> = []
let insertedValues: Array<Record<string, unknown>> = []

function makeChain() {
  const resolveNext = () => Promise.resolve(resultQueue.shift() ?? [])
  const chain: Record<string, unknown> = {}
  for (const method of [
    'from',
    'where',
    'orderBy',
    'limit',
    'offset',
    'leftJoin',
    'innerJoin',
    'groupBy',
    'returning',
  ]) {
    chain[method] = () => chain
  }
  const promise = resolveNext()
  chain.then = promise.then.bind(promise)
  chain.catch = promise.catch.bind(promise)
  chain.finally = promise.finally.bind(promise)
  return chain
}

vi.mock('../../utils/db', () => ({
  db: {
    select: () => makeChain(),
    insert: () => ({
      values: (values: Record<string, unknown>) => {
        insertedValues.push(values)
        return makeChain()
      },
    }),
    update: () => ({
      set: (values: Record<string, unknown>) => {
        updatedValues.push(values)
        return { where: () => Promise.resolve([]) }
      },
    }),
  },
}))

import {
  canEditContract,
  canTransitionContract,
  effectiveContractStatus,
  hasContractExpired,
  isSelfApproval,
} from '../hr-contract-policy'
import {
  createContract,
  decideContract,
  submitContract,
  updateContract,
} from '../hr-contracts'
import type { ActorProfile } from '../../utils/auth/actor'

const ACTOR: ActorProfile = {
  userId: 'user-1',
  teacherId: null,
  studentId: null,
  staffProfileId: null,
  children: [],
  guardianLinks: [],
  isStaff: true,
  isAdmin: false,
}

const CONTRACT_INPUT = {
  personType: 'teacher' as const,
  teacherId: 'teacher-1',
  contractNumber: 'CT-2026-001',
  contractType: 'permanent' as const,
  jobTitle: 'Mathematics Teacher',
  startDate: '2026-01-05',
  salaryAmount: 50000000,
  currency: 'NGN',
}

beforeEach(() => {
  resultQueue = []
  updatedValues = []
  insertedValues = []
})

describe('contract transition policy', () => {
  it('only allows reviewed lifecycle moves', () => {
    expect(canTransitionContract('draft', 'pending_approval')).toBe(true)
    expect(canTransitionContract('pending_approval', 'active')).toBe(true)
    expect(canTransitionContract('pending_approval', 'rejected')).toBe(true)
    expect(canTransitionContract('rejected', 'pending_approval')).toBe(true)
    expect(canTransitionContract('active', 'terminated')).toBe(true)

    expect(canTransitionContract('active', 'draft')).toBe(false)
    expect(canTransitionContract('terminated', 'active')).toBe(false)
    expect(canTransitionContract('draft', 'active')).toBe(false)
  })

  it('edits only drafts and rejected contracts', () => {
    expect(canEditContract('draft')).toBe(true)
    expect(canEditContract('rejected')).toBe(true)
    for (const status of [
      'pending_approval',
      'active',
      'terminated',
      'expired',
    ] as const) {
      expect(canEditContract(status)).toBe(false)
    }
  })

  it('surfaces a passed end date as expired', () => {
    expect(hasContractExpired('2026-06-30', '2026-07-01')).toBe(true)
    expect(hasContractExpired(null, '2026-07-01')).toBe(false)
    expect(effectiveContractStatus('active', '2026-06-30', '2026-07-01')).toBe(
      'expired',
    )
    expect(effectiveContractStatus('active', null, '2026-07-01')).toBe('active')
  })

  it('detects self-approval', () => {
    expect(isSelfApproval('user-1', 'user-1')).toBe(true)
    expect(isSelfApproval('user-1', 'user-2')).toBe(false)
    expect(isSelfApproval(null, 'user-2')).toBe(false)
  })
})

describe('contract service guards', () => {
  it('rejects an unknown teacher', async () => {
    resultQueue = [[]]
    await expect(createContract(CONTRACT_INPUT, ACTOR)).rejects.toMatchObject({
      statusCode: 422,
    })
  })

  it('refuses to edit an active contract', async () => {
    resultQueue = [[{ id: 'contract-1', status: 'active' }]]
    await expect(
      updateContract('contract-1', { jobTitle: 'New title' }, ACTOR),
    ).rejects.toMatchObject({ statusCode: 409 })
  })

  it('refuses to resubmit an active contract', async () => {
    resultQueue = [[{ id: 'contract-1', status: 'active' }]]
    await expect(submitContract('contract-1', ACTOR)).rejects.toMatchObject({
      statusCode: 409,
    })
  })

  it('prevents the drafter from approving their own contract', async () => {
    resultQueue = [
      [
        {
          id: 'contract-1',
          status: 'pending_approval',
          createdById: ACTOR.userId,
          signedAt: null,
        },
      ],
    ]
    await expect(
      decideContract('contract-1', { decision: 'approved' }, ACTOR),
    ).rejects.toMatchObject({ statusCode: 403 })
    expect(updatedValues).toHaveLength(0)
  })

  it('rejects a contract that is not awaiting approval', async () => {
    resultQueue = [[{ id: 'contract-1', status: 'draft' }]]
    await expect(
      decideContract('contract-1', { decision: 'approved' }, ACTOR),
    ).rejects.toMatchObject({ statusCode: 409 })
  })
})
