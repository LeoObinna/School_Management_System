/**
 * Encrypted logical backups and the restore drill (Phase 9).
 *
 * A backup snapshots a fixed manifest of operational tables into JSON,
 * checksums it, encrypts it (see `utils/backups/crypto`) and stores the
 * ciphertext in R2. D1 keeps the run metadata. The drill reads that
 * object back, decrypts it, verifies both checksums and compares the
 * per-table row counts with the recorded manifest — that comparison is
 * the restore evidence the phase gate asks for.
 *
 * Dependencies are injected ({@link BackupDeps}) so the cron task (raw
 * Worker env) and the API (request event) share one implementation and
 * tests can use an in-memory bucket.
 */
import type { H3Event } from 'h3'
import type { SQLiteTable } from 'drizzle-orm/sqlite-core'
import { desc, eq, inArray } from 'drizzle-orm'
import {
  academicSessions,
  auditLogs,
  backupRuns,
  campuses,
  classes,
  cmsPages,
  parents,
  payments,
  permissions,
  rolePermissions,
  roles,
  schoolSettings,
  sections,
  staffProfiles,
  studentEnrollments,
  studentInvoices,
  students,
  subjects,
  teachers,
  terms,
  userRoles,
  users,
} from '../../database/schema'
import type { BackupDrillEvidence, BackupRun, Paginated } from '../../shared/types'
import type { BackupListQuery } from '../../shared/schemas'
import { smsFieldError, smsNotFound } from '../utils/http-errors'
import {
  smsPaginate,
  type SmsDb,
} from '../utils/pagination'
import { databaseFor } from '../utils/db'
import { getR2Bucket, type R2BucketLike } from '../utils/storage'
import {
  BackupIntegrityError,
  decryptBackupBytes,
  deriveBackupKeyMaterial,
  encryptBackupBytes,
} from '../utils/backups/crypto'
import { sha256Hex } from '../utils/documents/crypto'
import { utf8ToBytes } from '../utils/auth/encoding'

type BackupRunRecord = typeof backupRuns.$inferSelect

export interface BackupDeps {
  db: SmsDb
  bucket: R2BucketLike
  keyMaterial: string
}

/**
 * The tables a pilot backup must be able to reconstruct: identity and
 * RBAC, school setup, the student/staff roster, placements, finance and
 * the audit trail. Order is parent-before-child so a future restore can
 * insert in this sequence.
 */
export const BACKUP_TABLES: ReadonlyArray<{
  name: string
  table: SQLiteTable
}> = [
  { name: 'campuses', table: campuses },
  { name: 'users', table: users },
  { name: 'roles', table: roles },
  { name: 'permissions', table: permissions },
  { name: 'role_permissions', table: rolePermissions },
  { name: 'user_roles', table: userRoles },
  { name: 'school_settings', table: schoolSettings },
  { name: 'academic_sessions', table: academicSessions },
  { name: 'terms', table: terms },
  { name: 'classes', table: classes },
  { name: 'sections', table: sections },
  { name: 'subjects', table: subjects },
  { name: 'students', table: students },
  { name: 'parents', table: parents },
  { name: 'teachers', table: teachers },
  { name: 'staff_profiles', table: staffProfiles },
  { name: 'student_enrollments', table: studentEnrollments },
  { name: 'student_invoices', table: studentInvoices },
  { name: 'payments', table: payments },
  { name: 'cms_pages', table: cmsPages },
  { name: 'audit_logs', table: auditLogs },
]

export const BACKUP_FORMAT = 'sms-backup-v1'

export interface BackupSnapshot {
  format: string
  generatedAt: string
  tables: Record<string, Array<Record<string, unknown>>>
}

/** Builds the dependency bundle from an authorized request event. */
export function backupDepsFromEvent(event: H3Event): BackupDeps {
  const config = useRuntimeConfig(event)
  return {
    db: databaseFor(event),
    bucket: getR2Bucket(event),
    keyMaterial: deriveBackupKeyMaterial(String(config.sessionSecret ?? '')),
  }
}

function parseCounts(value: string): Record<string, number> {
  try {
    const parsed = JSON.parse(value) as Record<string, unknown>
    const counts: Record<string, number> = {}
    for (const [key, entry] of Object.entries(parsed)) {
      if (typeof entry === 'number') counts[key] = entry
    }
    return counts
  } catch {
    return {}
  }
}

function toBackupRun(
  row: BackupRunRecord,
  createdByName: string | null,
): BackupRun {
  return {
    id: row.id,
    status: row.status,
    trigger: row.trigger,
    objectKey: row.objectKey,
    sizeBytes: row.sizeBytes,
    checksum: row.checksum,
    contentChecksum: row.contentChecksum,
    tableCount: row.tableCount,
    tableCounts: parseCounts(row.tableCountsJson),
    generatedAt: row.generatedAt,
    completedAt: row.completedAt ?? null,
    verifiedAt: row.verifiedAt ?? null,
    note: row.note ?? null,
    error: row.error ?? null,
    createdById: row.createdById ?? null,
    createdByName,
    createdAt: row.createdAt,
  }
}

/** Runs one backup and records its metadata. */
export async function createBackup(
  deps: BackupDeps,
  input: {
    trigger: 'manual' | 'scheduled'
    createdById?: string | null
    note?: string | null
  },
): Promise<BackupRun> {
  const generatedAt = new Date().toISOString()
  const tables: Record<string, Array<Record<string, unknown>>> = {}
  const tableCounts: Record<string, number> = {}

  for (const entry of BACKUP_TABLES) {
    const rows = (await deps.db
      .select()
      .from(entry.table)) as unknown as Array<Record<string, unknown>>
    tables[entry.name] = rows
    tableCounts[entry.name] = rows.length
  }

  const snapshot: BackupSnapshot = {
    format: BACKUP_FORMAT,
    generatedAt,
    tables,
  }
  const plaintext = utf8ToBytes(JSON.stringify(snapshot))
  const contentChecksum = await sha256Hex(plaintext)
  const ciphertext = await encryptBackupBytes(plaintext, deps.keyMaterial)
  const checksum = await sha256Hex(ciphertext)

  const id = crypto.randomUUID()
  const [year, month, day] = generatedAt.slice(0, 10).split('-')
  const objectKey = `backups/${year}/${month}/${day}/${id}.smsbak`
  await deps.bucket.put(objectKey, ciphertext, {
    httpMetadata: { contentType: 'application/octet-stream' },
  })

  const completedAt = new Date().toISOString()
  await deps.db.insert(backupRuns).values({
    id,
    status: 'completed',
    trigger: input.trigger,
    objectKey,
    sizeBytes: ciphertext.byteLength,
    checksum,
    contentChecksum,
    tableCount: BACKUP_TABLES.length,
    tableCountsJson: JSON.stringify(tableCounts),
    generatedAt,
    completedAt,
    note: input.note ?? null,
    createdById: input.createdById ?? null,
    createdAt: generatedAt,
  })

  return {
    id,
    status: 'completed',
    trigger: input.trigger,
    objectKey,
    sizeBytes: ciphertext.byteLength,
    checksum,
    contentChecksum,
    tableCount: BACKUP_TABLES.length,
    tableCounts,
    generatedAt,
    completedAt,
    verifiedAt: null,
    note: input.note ?? null,
    error: null,
    createdById: input.createdById ?? null,
    createdByName: null,
    createdAt: generatedAt,
  }
}

export async function listBackupRuns(
  deps: BackupDeps,
  query: BackupListQuery,
): Promise<Paginated<BackupRun>> {
  const where = query.status ? eq(backupRuns.status, query.status) : undefined
  const result = await smsPaginate<BackupRun>(deps.db, {
    table: backupRuns,
    where,
    orderBy: desc(backupRuns.createdAt),
    page: query.page,
    perPage: query.perPage,
  })

  const creatorIds = [
    ...new Set(result.data.map((run) => run.createdById).filter(Boolean)),
  ] as string[]
  const names = new Map<string, string>()
  if (creatorIds.length > 0) {
    const creators = await deps.db
      .select({ id: users.id, name: users.name })
      .from(users)
      .where(inArray(users.id, creatorIds))
    for (const creator of creators) names.set(creator.id, creator.name)
  }

  result.data = result.data.map((run) => ({
    ...run,
    createdByName: run.createdById
      ? names.get(run.createdById) ?? null
      : null,
  }))
  return result
}

async function readObjectBytes(
  bucket: R2BucketLike,
  key: string,
): Promise<Uint8Array | null> {
  const object = await bucket.get(key)
  if (!object || !object.body) return null
  return new Uint8Array(await new Response(object.body).arrayBuffer())
}

/**
 * Verifies a stored artifact: ciphertext checksum, decryption (GCM
 * authentication), plaintext checksum and per-table row counts. Throws
 * {@link BackupIntegrityError} on the first mismatch.
 */
export async function verifyBackupArtifact(
  bytes: Uint8Array,
  keyMaterial: string,
  expected: {
    checksum: string
    contentChecksum: string
    tableCounts: Record<string, number>
  },
): Promise<{
  generatedAt: string
  tables: Array<{ name: string; rows: number; expectedRows: number }>
}> {
  const checksum = await sha256Hex(bytes)
  if (checksum !== expected.checksum) {
    throw new BackupIntegrityError(
      'Stored backup checksum does not match the recorded value.',
    )
  }

  const plaintext = await decryptBackupBytes(bytes, keyMaterial)
  const contentChecksum = await sha256Hex(plaintext)
  if (contentChecksum !== expected.contentChecksum) {
    throw new BackupIntegrityError(
      'Decrypted backup content does not match the recorded checksum.',
    )
  }

  let snapshot: BackupSnapshot
  try {
    snapshot = JSON.parse(new TextDecoder().decode(plaintext)) as BackupSnapshot
  } catch {
    throw new BackupIntegrityError('Decrypted backup is not valid JSON.')
  }
  if (snapshot.format !== BACKUP_FORMAT || !snapshot.tables) {
    throw new BackupIntegrityError('Decrypted backup has an unknown format.')
  }

  const tables = Object.entries(expected.tableCounts).map(
    ([name, expectedRows]) => {
      const rows = Array.isArray(snapshot.tables[name])
        ? snapshot.tables[name]!.length
        : 0
      return { name, rows, expectedRows }
    },
  )
  const mismatched = tables.filter((table) => table.rows !== table.expectedRows)
  if (mismatched.length > 0) {
    throw new BackupIntegrityError(
      `Restore count mismatch for ${mismatched
        .map((table) => `${table.name} (${table.rows}/${table.expectedRows})`)
        .join(', ')}.`,
    )
  }

  return { generatedAt: snapshot.generatedAt, tables }
}

/** Decrypts and verifies one run, returning restore evidence. */
export async function runBackupDrill(
  deps: BackupDeps,
  id: string,
): Promise<BackupDrillEvidence> {
  const rows = await deps.db
    .select()
    .from(backupRuns)
    .where(eq(backupRuns.id, id))
    .limit(1)
  const run = rows[0]
  if (!run) throw smsNotFound('Backup run not found.')

  const bytes = await readObjectBytes(deps.bucket, run.objectKey)
  if (!bytes) {
    await deps.db
      .update(backupRuns)
      .set({ status: 'failed', error: 'Backup object is missing from storage.' })
      .where(eq(backupRuns.id, id))
    throw smsNotFound('Backup object is missing from storage.')
  }

  const verifiedAt = new Date().toISOString()
  try {
    const verified = await verifyBackupArtifact(bytes, deps.keyMaterial, {
      checksum: run.checksum,
      contentChecksum: run.contentChecksum,
      tableCounts: parseCounts(run.tableCountsJson),
    })
    await deps.db
      .update(backupRuns)
      .set({ status: 'verified', verifiedAt, error: null })
      .where(eq(backupRuns.id, id))

    return {
      runId: id,
      objectKey: run.objectKey,
      checksumMatches: true,
      contentChecksumMatches: true,
      tableCountMatches: true,
      sizeBytes: bytes.byteLength,
      generatedAt: verified.generatedAt,
      tables: verified.tables,
      verifiedAt,
    }
  } catch (error) {
    const message =
      error instanceof BackupIntegrityError || error instanceof Error
        ? error.message
        : 'Restore drill failed.'
    await deps.db
      .update(backupRuns)
      .set({ status: 'failed', error: message })
      .where(eq(backupRuns.id, id))
    throw smsFieldError('backup', message)
  }
}
