/**
 * Phase 9 gate — encrypted backups and the restore drill.
 *
 * Proves the artifact is unreadable without the derived key, detects
 * tampering, and that the drill produces restore evidence only when the
 * decrypted snapshot matches the recorded checksums and row counts.
 */
import { beforeEach, describe, expect, it } from 'vitest'
import {
  BackupIntegrityError,
  decryptBackupBytes,
  deriveBackupKeyMaterial,
  encryptBackupBytes,
} from '../../utils/backups/crypto'
import { sha256Hex } from '../../utils/documents/crypto'
import { utf8ToBytes } from '../../utils/auth/encoding'
import type { R2BucketLike } from '../../utils/storage'
import {
  BACKUP_FORMAT,
  BACKUP_TABLES,
  createBackup,
  runBackupDrill,
  verifyBackupArtifact,
  type BackupDeps,
} from '../backup'

const KEY = 'test-session-secret'

function createBucket() {
  const store = new Map<string, Uint8Array>()
  const bucket: R2BucketLike = {
    put: async (key, value) => {
      const bytes =
        value instanceof Uint8Array
          ? value
          : new Uint8Array(value as ArrayBuffer)
      store.set(key, bytes)
    },
    get: async (key) => {
      const bytes = store.get(key)
      if (!bytes) return null
      return {
        body: new Response(bytes as unknown as BodyInit).body,
        size: bytes.byteLength,
      }
    },
    delete: async (key) => {
      store.delete(key)
    },
  }
  return { bucket, store }
}

function snapshotBytes(tables: Record<string, unknown[]>) {
  return utf8ToBytes(
    JSON.stringify({
      format: BACKUP_FORMAT,
      generatedAt: '2026-12-01T00:00:00.000Z',
      tables,
    }),
  )
}

describe('backup crypto', () => {
  it('requires a configured secret', () => {
    expect(() => deriveBackupKeyMaterial('')).toThrow(/SESSION_SECRET/)
  })

  it('round-trips and rejects a wrong key or tampered bytes', async () => {
    const plaintext = utf8ToBytes('{"hello":"world"}')
    const encrypted = await encryptBackupBytes(plaintext, KEY)
    expect(new TextDecoder().decode(encrypted.slice(0, 7))).toBe('SMSBAK1')

    const decrypted = await decryptBackupBytes(encrypted, KEY)
    expect(new TextDecoder().decode(decrypted)).toBe('{"hello":"world"}')

    await expect(
      decryptBackupBytes(encrypted, 'another-secret'),
    ).rejects.toThrow(BackupIntegrityError)

    const tampered = new Uint8Array(encrypted)
    tampered[tampered.length - 1] = tampered[tampered.length - 1]! ^ 0xff
    await expect(decryptBackupBytes(tampered, KEY)).rejects.toThrow(
      BackupIntegrityError,
    )

    await expect(
      decryptBackupBytes(utf8ToBytes('not-a-backup'), KEY),
    ).rejects.toThrow(BackupIntegrityError)
  })
})

describe('backup creation and verification', () => {
  let deps: BackupDeps
  let store: Map<string, Uint8Array>
  let inserted: Array<Record<string, unknown>>

  beforeEach(() => {
    inserted = []
    const bucket = createBucket()
    store = bucket.store
    let calls = 0
    const fakeDb = {
      select: () => ({
        from: async () => {
          calls++
          return calls === 1 ? [{ id: 'campus-1' }] : []
        },
      }),
      insert: () => ({
        values: async (values: Record<string, unknown>) => {
          inserted.push(values)
        },
      }),
    }
    deps = {
      db: fakeDb as unknown as BackupDeps['db'],
      bucket: bucket.bucket,
      keyMaterial: deriveBackupKeyMaterial(KEY),
    }
  })

  it('writes one encrypted object and records the manifest', async () => {
    const run = await createBackup(deps, {
      trigger: 'manual',
      createdById: null,
    })

    expect(run.tableCount).toBe(BACKUP_TABLES.length)
    expect(run.tableCounts.campuses).toBe(1)
    expect(run.tableCounts.students).toBe(0)
    expect(run.objectKey.startsWith('backups/')).toBe(true)
    expect(run.objectKey.endsWith('.smsbak')).toBe(true)

    const stored = store.get(run.objectKey)!
    expect(stored).toBeInstanceOf(Uint8Array)
    expect(inserted).toHaveLength(1)
    expect(inserted[0]).toMatchObject({
      status: 'completed',
      trigger: 'manual',
      tableCount: BACKUP_TABLES.length,
    })

    const snapshot = JSON.parse(
      new TextDecoder().decode(
        await decryptBackupBytes(stored, deps.keyMaterial),
      ),
    ) as { format: string; tables: Record<string, unknown[]> }
    expect(snapshot.format).toBe(BACKUP_FORMAT)
    expect(Object.keys(snapshot.tables)).toHaveLength(BACKUP_TABLES.length)
  })

  it('accepts a matching artifact and rejects a count mismatch', async () => {
    const plaintext = snapshotBytes({ campuses: [{ id: '1' }], students: [] })
    const contentChecksum = await sha256Hex(plaintext)
    const artifact = await encryptBackupBytes(plaintext, KEY)
    const checksum = await sha256Hex(artifact)

    const verified = await verifyBackupArtifact(artifact, KEY, {
      checksum,
      contentChecksum,
      tableCounts: { campuses: 1, students: 0 },
    })
    expect(verified.tables).toEqual([
      { name: 'campuses', rows: 1, expectedRows: 1 },
      { name: 'students', rows: 0, expectedRows: 0 },
    ])

    await expect(
      verifyBackupArtifact(artifact, KEY, {
        checksum,
        contentChecksum,
        tableCounts: { campuses: 2 },
      }),
    ).rejects.toThrow(/Restore count mismatch/)
  })
})

describe('restore drill', () => {
  it('returns restore evidence and marks the run verified', async () => {
    const created = createBucket()
    let inserted: Record<string, unknown> = {}
    let calls = 0
    const writeDb = {
      select: () => ({
        from: async () => {
          calls++
          return calls === 1 ? [{ id: 'campus-1' }] : []
        },
      }),
      insert: () => ({
        values: async (values: Record<string, unknown>) => {
          inserted = values
        },
      }),
    }
    const run = await createBackup(
      {
        db: writeDb as unknown as BackupDeps['db'],
        bucket: created.bucket,
        keyMaterial: deriveBackupKeyMaterial(KEY),
      },
      { trigger: 'manual' },
    )

    const updates: Array<Record<string, unknown>> = []
    const drillDb = {
      select: () => ({
        from: () => ({
          where: () => ({
            limit: async () => [inserted],
          }),
        }),
      }),
      update: () => ({
        set: (values: Record<string, unknown>) => {
          updates.push(values)
          return { where: async () => [] }
        },
      }),
    }

    const evidence = await runBackupDrill(
      {
        db: drillDb as unknown as BackupDeps['db'],
        bucket: created.bucket,
        keyMaterial: deriveBackupKeyMaterial(KEY),
      },
      run.id,
    )

    expect(evidence.runId).toBe(run.id)
    expect(evidence.checksumMatches).toBe(true)
    expect(evidence.contentChecksumMatches).toBe(true)
    expect(evidence.tableCountMatches).toBe(true)
    expect(evidence.tables).toHaveLength(BACKUP_TABLES.length)
    expect(updates).toContainEqual(
      expect.objectContaining({ status: 'verified' }),
    )
  })

  it('fails the drill on a tampered object and records the error', async () => {
    const created = createBucket()
    let inserted: Record<string, unknown> = {}
    let calls = 0
    const writeDb = {
      select: () => ({
        from: async () => {
          calls++
          return calls === 1 ? [{ id: 'campus-1' }] : []
        },
      }),
      insert: () => ({
        values: async (values: Record<string, unknown>) => {
          inserted = values
        },
      }),
    }
    const run = await createBackup(
      {
        db: writeDb as unknown as BackupDeps['db'],
        bucket: created.bucket,
        keyMaterial: deriveBackupKeyMaterial(KEY),
      },
      { trigger: 'manual' },
    )

    // Flip one ciphertext byte; the stored checksum no longer matches.
    const stored = created.store.get(run.objectKey)!
    stored[stored.length - 1] = stored[stored.length - 1]! ^ 0xff

    const updates: Array<Record<string, unknown>> = []
    const drillDb = {
      select: () => ({
        from: () => ({
          where: () => ({
            limit: async () => [inserted],
          }),
        }),
      }),
      update: () => ({
        set: (values: Record<string, unknown>) => {
          updates.push(values)
          return { where: async () => [] }
        },
      }),
    }

    await expect(
      runBackupDrill(
        {
          db: drillDb as unknown as BackupDeps['db'],
          bucket: created.bucket,
          keyMaterial: deriveBackupKeyMaterial(KEY),
        },
        run.id,
      ),
    ).rejects.toMatchObject({ statusCode: 422 })
    expect(updates).toContainEqual(
      expect.objectContaining({ status: 'failed' }),
    )
  })
})
