/**
 * Phase 9 gate — staged import service lifecycle.
 *
 * The Drizzle layer is mocked with the chainable thenable used by the
 * other service tests; the queue returns results in call order. These
 * tests pin the two safety properties the phase requires: commit must
 * re-fence admission numbers taken after validation, and rollback must
 * refuse batches whose students already have an enrolment.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'

let resultQueue: unknown[][] = []
let batches: unknown[][] = []
let updates: Array<Record<string, unknown>> = []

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
    insert: () => ({ values: () => Promise.resolve([]) }),
    update: () => ({
      set: (values: Record<string, unknown>) => {
        updates.push(values)
        return { where: () => Promise.resolve([]) }
      },
    }),
    delete: () => ({ where: () => Promise.resolve([]) }),
    batch: (items: unknown[]) => {
      batches.push(items)
      return Promise.resolve([])
    },
  },
}))

import {
  commitImportJob,
  getImportErrorReport,
  rollbackImportJob,
} from '../imports'

const JOB = {
  id: '11111111-1111-4111-8111-111111111111',
  target: 'students',
  filename: 'students.csv',
  status: 'validated',
  sourceText: 'admission_number,first_name,last_name\nADM-1,Ada,Okafor\n',
  sourceChecksum: 'abc',
  totalRows: 3,
  validRows: 1,
  errorRows: 2,
  committedRows: 0,
  createdById: null,
  note: null,
  sessionId: null,
  termId: null,
  resultJson: null,
  committedAt: null,
  rolledBackAt: null,
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-01-01T00:00:00.000Z',
}

function row(overrides: Record<string, unknown>) {
  return {
    id: 'row-1',
    jobId: JOB.id,
    rowNumber: 2,
    status: 'valid',
    rawJson: '{"admission_number":"ADM-1","first_name":"Ada","last_name":"Okafor"}',
    normalizedJson: JSON.stringify({
      admissionNumber: 'ADM-1',
      firstName: 'Ada',
      lastName: 'Okafor',
      otherNames: null,
      gender: null,
      dateOfBirth: null,
      status: 'applicant',
    }),
    errorsJson: null,
    createdRecordId: null,
    createdAt: '2026-01-01T00:00:00.000Z',
    ...overrides,
  }
}

beforeEach(() => {
  resultQueue = []
  batches = []
  updates = []
})

describe('import error report', () => {
  it('returns only failed rows with their messages', async () => {
    resultQueue = [
      [{ job: JOB, createdByName: null }],
      [
        row({ id: 'row-1', rowNumber: 2 }),
        row({
          id: 'row-2',
          rowNumber: 3,
          status: 'error',
          normalizedJson: null,
          errorsJson: JSON.stringify(['last_name is required.']),
          rawJson:
            '{"admission_number":"ADM-2","first_name":"Grace","last_name":""}',
        }),
      ],
    ]

    const report = await getImportErrorReport(JOB.id)
    expect(report.totalRows).toBe(3)
    expect(report.errors).toHaveLength(1)
    expect(report.errors[0]).toEqual({
      rowNumber: 3,
      errors: ['last_name is required.'],
      raw: {
        admission_number: 'ADM-2',
        first_name: 'Grace',
        last_name: '',
      },
    })
  })
})

describe('commit', () => {
  it('blocks and re-marks rows whose admission number appeared later', async () => {
    resultQueue = [
      [{ job: JOB, createdByName: null }],
      [row({})],
      // Fresh plan: admission numbers, classes, guardians.
      [{ admissionNumber: 'ADM-1' }],
      [],
      [],
    ]

    await expect(
      commitImportJob(JOB.id, { userId: null, finance: null }),
    ).rejects.toMatchObject({ statusCode: 409 })

    // One batch marks the row as an error and decrements the valid count.
    expect(batches).toHaveLength(1)
    expect(updates.some((update) => update.status === 'error')).toBe(true)
    expect(updates.some((update) => update.errorRows === 3)).toBe(true)
  })
})

describe('rollback', () => {
  const actor = { userId: null }
  const studentId = '22222222-2222-4222-8222-222222222222'
  const committed = [
    { job: { ...JOB, status: 'committed', committedRows: 1 }, createdByName: null },
  ]

  it('refuses a batch that is not committed', async () => {
    resultQueue = [[{ job: JOB, createdByName: null }]]
    await expect(rollbackImportJob(JOB.id, actor)).rejects.toMatchObject({
      statusCode: 409,
    })
  })

  it('refuses once an imported pupil has been used (here: placed again)', async () => {
    resultQueue = [
      committed,
      [row({ status: 'committed', createdRecordId: studentId })],
      [{ id: studentId }], // still exists
      [], // portal account
      [], // payments
      [], // other bills
      [{ id: studentId, enrollmentId: 'not-from-this-batch' }],
    ]

    await expect(rollbackImportJob(JOB.id, actor)).rejects.toMatchObject({
      statusCode: 409,
      message: expect.stringContaining('1 pupil(s) have been placed again since'),
    })
    expect(batches).toHaveLength(0)
  })

  it('refuses when an imported pupil has payments', async () => {
    resultQueue = [
      committed,
      [row({ status: 'committed', createdRecordId: studentId })],
      [{ id: studentId }],
      [],
      [{ id: studentId }],
    ]
    await expect(rollbackImportJob(JOB.id, actor)).rejects.toMatchObject({
      message: expect.stringContaining('have payments'),
    })
    expect(batches).toHaveLength(0)
  })

  it('deletes created records and marks the batch rolled back', async () => {
    resultQueue = [
      committed,
      [row({ status: 'committed', createdRecordId: studentId })],
      [{ id: studentId }],
      [], [], [], [], [], [], [], [], // nothing else touched the pupil
      [{ job: { ...JOB, status: 'rolled_back' }, createdByName: null }],
      [row({ status: 'rolled_back', createdRecordId: studentId })],
    ]

    const job = await rollbackImportJob(JOB.id, actor)
    expect(job.status).toBe('rolled_back')
    expect(updates).toContainEqual(
      expect.objectContaining({ status: 'rolled_back' }),
    )
  })
})
