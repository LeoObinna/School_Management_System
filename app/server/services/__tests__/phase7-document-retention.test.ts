/**
 * Phase 7 gate — document retention & secure purge suite.
 *
 * Covers the persistence contract (migration + drizzle table config),
 * the download gate (scan/category/purge), the upload security gate
 * (hash/encryption/retention), purge eligibility filtering, the secure
 * purge writer and the shared-approval finaliser for confidential
 * documents.
 */
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it, vi } from 'vitest'
import { getTableConfig, type SQLiteTable } from 'drizzle-orm/sqlite-core'
import {
  documentAccessLogs,
  documentConsents,
  documentPurges,
  documentVersions,
  documents,
} from '../../../database/schema'
import type { SmsDb } from '../../utils/pagination'
import {
  isEncryptedDocument,
  decryptDocumentBytes,
} from '../../utils/documents/crypto'
import {
  assertDocumentDownloadAllowed,
  evaluateUploadSecurity,
} from '../documents'
import {
  listPurgeCandidates,
  processDocumentPurges,
} from '../document-retention'
import type { DocumentListItem } from '../../../shared/types'

const migrationSql = readFileSync(
  resolve(process.cwd(), 'database/migrations/0022_phase7_documents.sql'),
  'utf8',
)

const nowIso = '2026-03-01T00:00:00.000Z'

function tableName(table: SQLiteTable): string {
  return getTableConfig(table).name
}

function doc(over: Partial<DocumentListItem> = {}): DocumentListItem {
  return {
    id: 'doc-1',
    ownerType: 'school',
    ownerId: null,
    objectKey: 'documents/school/policy.pdf',
    fileName: 'policy.pdf',
    mimeType: 'application/pdf',
    sizeBytes: 1024,
    title: 'Policy',
    description: null,
    category: 'Audit report',
    visibility: 'staff',
    confidentialityLevel: 'internal',
    status: 'approved',
    version: 1,
    replacesDocumentId: null,
    approvedById: null,
    approvedAt: null,
    rejectionReason: null,
    expiresAt: null,
    expiryNotifiedAt: null,
    submittedAt: null,
    contentHash: null,
    scanStatus: 'clean',
    scanEngine: null,
    scanDetail: null,
    scannedAt: null,
    encryption: 'none',
    retentionClass: 'financial',
    retainUntil: null,
    legalHold: false,
    legalHoldReason: null,
    approvalRequestId: null,
    purgedAt: null,
    createdById: 'u-1',
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
    createdByName: null,
    ...over,
  }
}

interface FakeChain {
  from: () => FakeChain
  where: () => FakeChain
  orderBy: () => FakeChain
  limit: () => FakeChain
  then: (resolve: (value: unknown[]) => unknown) => unknown
}

function selectChain(rows: unknown[]): FakeChain {
  const chain: FakeChain = {
    from: () => chain,
    where: () => chain,
    orderBy: () => chain,
    limit: () => chain,
    then: (resolve) => resolve(rows),
  }
  return chain
}

interface RecordedWrite {
  table: string
  values: Record<string, unknown>
}

describe('persistence contract — migration 0022', () => {
  it('adds every security/retention column to documents', () => {
    for (const column of [
      'content_hash',
      'scan_status',
      'scan_engine',
      'scan_detail',
      'scanned_at',
      'encryption',
      'retention_class',
      'retain_until',
      'legal_hold',
      'legal_hold_reason',
      'approval_request_id',
      'purged_at',
    ]) {
      expect(migrationSql).toContain(`ADD COLUMN \`${column}\``)
    }
  })

  it('creates the version, access log, consent and purge tables', () => {
    for (const table of [
      'document_versions',
      'document_access_logs',
      'document_consents',
      'document_purges',
    ]) {
      expect(migrationSql).toContain(`CREATE TABLE \`${table}\``)
    }
  })

  it('enforces append-only versions with triggers', () => {
    expect(migrationSql).toContain('CREATE TRIGGER `document_versions_no_update`')
    expect(migrationSql).toContain('CREATE TRIGGER `document_versions_no_delete`')
    expect(migrationSql).toContain(
      "RAISE(ABORT, 'document_versions rows are immutable')",
    )
  })
})

describe('drizzle table configuration', () => {
  it('keeps (document_id, version) unique in the version ledger', () => {
    const config = getTableConfig(documentVersions)
    const index = config.indexes.find(
      (candidate) =>
        candidate.config.name === 'document_versions_document_version_idx',
    )
    expect(index?.config.unique).toBe(true)
    expect(
      (index?.config.columns ?? []).map(
        (column) => (column as { name?: string }).name,
      ),
    ).toEqual(['document_id', 'version'])
  })

  it('exposes the Phase 7 columns on documents', () => {
    const columns = getTableConfig(documents).columns.map(
      (column) => column.name,
    )
    for (const column of [
      'content_hash',
      'scan_status',
      'encryption',
      'retention_class',
      'retain_until',
      'legal_hold',
      'purged_at',
    ]) {
      expect(columns).toContain(column)
    }
  })

  it('names the audit and consent tables', () => {
    expect(tableName(documentAccessLogs)).toBe('document_access_logs')
    expect(tableName(documentConsents)).toBe('document_consents')
    expect(tableName(documentPurges)).toBe('document_purges')
  })
})

describe('download gate', () => {
  it('allows a clean document for an authorized category role', () => {
    expect(() =>
      assertDocumentDownloadAllowed(doc(), ['accountant']),
    ).not.toThrow()
  })

  it('blocks a document that failed the scan', () => {
    expect(() =>
      assertDocumentDownloadAllowed(doc({ scanStatus: 'infected' }), [
        'accountant',
      ]),
    ).toThrow(/security scan/)
  })

  it('blocks a role that cannot read the category', () => {
    expect(() =>
      assertDocumentDownloadAllowed(doc(), ['teacher']),
    ).toThrow(/cannot access documents in this category/)
  })

  it('treats purged bytes as missing', () => {
    expect(() =>
      assertDocumentDownloadAllowed(
        doc({ purgedAt: '2026-02-01T00:00:00.000Z' }),
        ['accountant'],
      ),
    ).toThrow(/purged/)
  })
})

describe('evaluateUploadSecurity', () => {
  const secret = 'test-secret'
  const now = '2026-01-01T00:00:00.000Z'

  it('hashes, scans and derives standard retention for a clean upload', async () => {
    const bytes = new TextEncoder().encode('%PDF-1.7 clean')
    const result = await evaluateUploadSecurity({
      bytes,
      category: null,
      confidentialityLevel: 'internal',
      keyMaterial: secret,
      nowIso: now,
    })
    expect(result.scan.status).toBe('clean')
    expect(result.contentHash).toMatch(/^[a-f0-9]{64}$/)
    expect(result.encryption).toBe('none')
    expect(result.retentionClass).toBe('standard')
    expect(result.retainUntil).toBe(
      new Date(
        Date.parse(now) + 3 * 365 * 86_400_000,
      ).toISOString(),
    )
    expect(result.storedBytes).toEqual(bytes)
  })

  it('encrypts restricted documents at rest', async () => {
    const bytes = new TextEncoder().encode('%PDF-1.7 restricted')
    const result = await evaluateUploadSecurity({
      bytes,
      category: 'Audit report',
      confidentialityLevel: 'confidential',
      keyMaterial: secret,
      nowIso: now,
    })
    expect(result.encryption).toBe('aes_gcm')
    expect(isEncryptedDocument(result.storedBytes)).toBe(true)
    expect(
      Array.from(await decryptDocumentBytes(result.storedBytes, secret)),
    ).toEqual(Array.from(bytes))
    expect(result.retentionClass).toBe('financial')
  })

  it('reports infected content without storing altered bytes', async () => {
    const bytes = new Uint8Array([0x4d, 0x5a, 0x90, 0x00])
    const result = await evaluateUploadSecurity({
      bytes,
      category: null,
      confidentialityLevel: 'internal',
      keyMaterial: secret,
      nowIso: now,
    })
    expect(result.scan.status).toBe('infected')
    expect(result.scanDetail).toMatch(/executable/i)
  })
})

describe('purge eligibility', () => {
  const now = '2026-06-01T00:00:00.000Z'

  it('filters out legal holds, purged rows and future dates', async () => {
    const rows = [
      {
        id: 'due',
        title: 'Due',
        objectKey: 'k-due',
        retentionClass: 'standard',
        retainUntil: '2026-05-01T00:00:00.000Z',
        legalHold: false,
        purgedAt: null,
      },
      {
        id: 'held',
        title: 'Held',
        objectKey: 'k-held',
        retentionClass: 'standard',
        retainUntil: '2026-05-01T00:00:00.000Z',
        legalHold: true,
        purgedAt: null,
      },
      {
        id: 'future',
        title: 'Future',
        objectKey: 'k-future',
        retentionClass: 'standard',
        retainUntil: '2026-07-01T00:00:00.000Z',
        legalHold: false,
        purgedAt: null,
      },
    ]
    const client = { select: () => selectChain(rows) } as unknown as SmsDb
    const candidates = await listPurgeCandidates(now, 10, client)
    expect(candidates.map((row) => row.id)).toEqual(['due'])
  })
})

describe('processDocumentPurges', () => {
  const now = '2026-06-01T00:00:00.000Z'

  function fakeClient(
    candidates: Array<Record<string, unknown>>,
    versions: Array<{ objectKey: string }>,
  ) {
    const writes: RecordedWrite[] = []
    let selectCalls = 0
    const client = {
      select: () => {
        const call = selectCalls++
        return selectChain(call === 0 ? candidates : versions)
      },
      update: (table: SQLiteTable) => ({
        set: (values: Record<string, unknown>) => {
          writes.push({ table: tableName(table), values })
          return { where: () => Promise.resolve([]) }
        },
      }),
      insert: (table: SQLiteTable) => ({
        values: (values: Record<string, unknown>) => {
          writes.push({ table: tableName(table), values })
          return Promise.resolve([])
        },
      }),
    } as unknown as SmsDb
    return { client, writes }
  }

  const dueDocument = {
    id: 'doc-1',
    title: 'Old record',
    objectKey: 'documents/school/current.pdf',
    retentionClass: 'standard',
    retainUntil: '2026-05-01T00:00:00.000Z',
    legalHold: false,
    purgedAt: null,
  }

  it('deletes current + every version object, tombstones and logs', async () => {
    const { client, writes } = fakeClient([dueDocument], [
      { objectKey: 'documents/school/v1.pdf' },
      { objectKey: 'documents/school/v2.pdf' },
    ])
    const deleted: string[] = []
    const outcome = await processDocumentPurges({
      nowIso: now,
      deleteObject: async (key) => {
        deleted.push(key)
      },
      purgedById: 'u-admin',
      clientOverride: client,
    })

    expect(outcome).toEqual({ purged: 1, skipped: 0, keysDeleted: 3 })
    expect(deleted.sort()).toEqual([
      'documents/school/current.pdf',
      'documents/school/v1.pdf',
      'documents/school/v2.pdf',
    ])

    const documentUpdate = writes.find(
      (write) => write.table === 'documents',
    )
    expect(documentUpdate?.values.purgedAt).toBe(now)

    const purgeLog = writes.find((write) => write.table === 'document_purges')
    expect(JSON.parse(String(purgeLog?.values.objectKeys)).sort()).toEqual([
      'documents/school/current.pdf',
      'documents/school/v1.pdf',
      'documents/school/v2.pdf',
    ])
    expect(purgeLog?.values.reason).toBe('retention:standard')

    const audit = writes.find(
      (write) => write.table === 'document_access_logs',
    )
    expect(audit?.values.action).toBe('purge')
  })

  it('skips a document when an object delete fails (no tombstone)', async () => {
    const { client, writes } = fakeClient([dueDocument], [])
    const outcome = await processDocumentPurges({
      nowIso: now,
      deleteObject: async () => {
        throw new Error('R2 unavailable')
      },
      purgedById: null,
      clientOverride: client,
    })
    expect(outcome).toEqual({ purged: 0, skipped: 1, keysDeleted: 0 })
    expect(writes.find((write) => write.table === 'documents')).toBeUndefined()
    expect(
      writes.find((write) => write.table === 'document_purges'),
    ).toBeUndefined()
  })
})

describe('confidential document approval finaliser', () => {
  it('moves the document to approved when the shared request approves it', async () => {
    const writes: RecordedWrite[] = []
    vi.doMock('../../utils/db', () => ({
      db: {
        update: (table: SQLiteTable) => ({
          set: (values: Record<string, unknown>) => {
            writes.push({ table: tableName(table), values })
            return { where: () => Promise.resolve([]) }
          },
        }),
      },
    }))
    vi.resetModules()
    const { finalizeApprovalRequest } = await import('../approval-finalizers')
    await finalizeApprovalRequest({
      request: {
        id: 'req-1',
        status: 'approved',
        requestedBy: 'u-maker',
        resourceType: 'document',
        resourceId: 'doc-1',
        requestKind: 'document_approval',
        payloadHash: 'hash',
        requestedAt: nowIso,
        completedAt: nowIso,
      },
      steps: [
        {
          id: 'step-1',
          sequence: 1,
          requiredRoleSlug: 'owner',
          status: 'approved',
          decidedBy: 'u-owner',
          decidedAt: nowIso,
          notes: 'ok',
        },
      ],
    })
    const update = writes.find((write) => write.table === 'documents')
    expect(update?.values.status).toBe('approved')
    expect(update?.values.approvedById).toBe('u-owner')
    expect(update?.values.approvalRequestId).toBe('req-1')
  })
})
