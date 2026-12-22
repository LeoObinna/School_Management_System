/**
 * Staged CSV import (Phase 9).
 *
 * An import is uploaded, parsed and validated row-by-row before any
 * domain record is written. The raw CSV is kept on the job row so the
 * preview can be re-rendered and the error report re-exported without a
 * second upload. `import_job_rows` is the staging ledger: each row keeps
 * its source record, the normalized payload, validation errors and (after
 * commit) the id of the record it created, which is what rollback uses.
 */
import {
  index,
  integer,
  sqliteTable,
  text,
  uniqueIndex,
} from 'drizzle-orm/sqlite-core'
import { users } from './core'
import { academicSessions, terms } from './academics'
import {
  importJobStatusEnum,
  importRowStatusEnum,
  importTargetEnum,
} from './enums'

export const importJobs = sqliteTable(
  'import_jobs',
  {
    id: text('id')
      .primaryKey()
      .$defaultFn(() => crypto.randomUUID()),
    target: importTargetEnum('target').default('students').notNull(),
    filename: text('filename').notNull(),
    status: importJobStatusEnum('status').default('validated').notNull(),
    // Raw upload (CSV only — see phase 9 training notes).
    sourceText: text('source_text').notNull(),
    sourceChecksum: text('source_checksum').notNull(),
    totalRows: integer('total_rows').default(0).notNull(),
    validRows: integer('valid_rows').default(0).notNull(),
    errorRows: integer('error_rows').default(0).notNull(),
    committedRows: integer('committed_rows').default(0).notNull(),
    createdById: text('created_by_id').references(() => users.id, {
      onDelete: 'set null',
    }),
    note: text('note'),
    // Phase 4: where imported pupils are placed, and what the commit made.
    sessionId: text('session_id').references(() => academicSessions.id, {
      onDelete: 'set null',
    }),
    termId: text('term_id').references(() => terms.id, { onDelete: 'set null' }),
    resultJson: text('result_json'),
    committedAt: text('committed_at'),
    rolledBackAt: text('rolled_back_at'),
    createdAt: text('created_at')
      .$defaultFn(() => new Date().toISOString())
      .notNull(),
    updatedAt: text('updated_at')
      .$defaultFn(() => new Date().toISOString())
      .notNull(),
  },
  (t) => ({
    statusIdx: index('import_jobs_status_idx').on(t.status),
    createdIdx: index('import_jobs_created_idx').on(t.createdAt),
  }),
)

export const importJobRows = sqliteTable(
  'import_job_rows',
  {
    id: text('id')
      .primaryKey()
      .$defaultFn(() => crypto.randomUUID()),
    jobId: text('job_id')
      .notNull()
      .references(() => importJobs.id, { onDelete: 'cascade' }),
    /** 1-based line number in the uploaded file (header is line 1). */
    rowNumber: integer('row_number').notNull(),
    status: importRowStatusEnum('status').notNull(),
    rawJson: text('raw_json').notNull(),
    normalizedJson: text('normalized_json'),
    errorsJson: text('errors_json'),
    /**
     * Id of the record created on commit. Deliberately not a foreign key:
     * rollback deletes the record but must keep the staging evidence.
     */
    createdRecordId: text('created_record_id'),
    createdAt: text('created_at')
      .$defaultFn(() => new Date().toISOString())
      .notNull(),
  },
  (t) => ({
    rowIdx: uniqueIndex('import_job_rows_job_row_idx').on(
      t.jobId,
      t.rowNumber,
    ),
    jobStatusIdx: index('import_job_rows_job_status_idx').on(
      t.jobId,
      t.status,
    ),
  }),
)
