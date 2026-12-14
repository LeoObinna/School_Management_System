/**
 * Encrypted logical backups (Phase 9).
 *
 * A backup is a JSON snapshot of the manifest tables, checksummed and
 * AES-GCM encrypted before it leaves the Worker, then stored in R2. D1
 * keeps only the run metadata; the restore drill reads the object back,
 * decrypts it and compares the table counts with the recorded manifest
 * to produce restore evidence.
 */
import {
  index,
  integer,
  sqliteTable,
  text,
} from 'drizzle-orm/sqlite-core'
import { users } from './core'
import { backupRunStatusEnum, backupTriggerEnum } from './enums'

export const backupRuns = sqliteTable(
  'backup_runs',
  {
    id: text('id')
      .primaryKey()
      .$defaultFn(() => crypto.randomUUID()),
    status: backupRunStatusEnum('status').default('completed').notNull(),
    trigger: backupTriggerEnum('trigger').default('manual').notNull(),
    objectKey: text('object_key').notNull(),
    /** Size of the encrypted object written to R2. */
    sizeBytes: integer('size_bytes').notNull(),
    /** SHA-256 of the stored ciphertext (transport/object tamper check). */
    checksum: text('checksum').notNull(),
    /** SHA-256 of the plaintext snapshot (restore drill comparison). */
    contentChecksum: text('content_checksum').notNull(),
    tableCount: integer('table_count').notNull(),
    /** JSON object: table name -> row count. */
    tableCountsJson: text('table_counts_json').notNull(),
    generatedAt: text('generated_at').notNull(),
    completedAt: text('completed_at'),
    verifiedAt: text('verified_at'),
    note: text('note'),
    error: text('error'),
    createdById: text('created_by_id').references(() => users.id, {
      onDelete: 'set null',
    }),
    createdAt: text('created_at')
      .$defaultFn(() => new Date().toISOString())
      .notNull(),
  },
  (t) => ({
    statusIdx: index('backup_runs_status_idx').on(t.status),
    createdIdx: index('backup_runs_created_idx').on(t.createdAt),
  }),
)
