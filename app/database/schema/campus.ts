/**
 * Campus and department structure (Phase 27 foundation).
 *
 * The system is multi-campus ready from the start: one default campus is
 * seeded, and campus-owned records carry a `campus_id` scope. Departments
 * replace free-text department names for authorization (HoD scope, HR,
 * document categories) and stay optional for existing data.
 */
import {
  sqliteTable,
  text,
  integer,
  uniqueIndex,
} from 'drizzle-orm/sqlite-core'

/** Deterministic ID of the seeded default campus (migration 0013). */
export const DEFAULT_CAMPUS_ID = 'campus-main'

export const campuses = sqliteTable(
  'campuses',
  {
    id: text('id')
      .primaryKey()
      .$defaultFn(() => crypto.randomUUID()),
    name: text('name').notNull(),
    code: text('code').notNull(),
    timezone: text('timezone').default('Africa/Lagos').notNull(),
    address: text('address'),
    isActive: integer('is_active', { mode: 'boolean' })
      .default(true)
      .notNull(),
    createdAt: text('created_at')
      .$defaultFn(() => new Date().toISOString())
      .notNull(),
    updatedAt: text('updated_at')
      .$defaultFn(() => new Date().toISOString())
      .notNull(),
  },
  (t) => ({
    codeIdx: uniqueIndex('campuses_code_idx').on(t.code),
  }),
)

export const departments = sqliteTable(
  'departments',
  {
    id: text('id')
      .primaryKey()
      .$defaultFn(() => crypto.randomUUID()),
    campusId: text('campus_id')
      .notNull()
      .references(() => campuses.id, { onDelete: 'restrict' }),
    name: text('name').notNull(),
    code: text('code').notNull(),
    isActive: integer('is_active', { mode: 'boolean' })
      .default(true)
      .notNull(),
    createdAt: text('created_at')
      .$defaultFn(() => new Date().toISOString())
      .notNull(),
    updatedAt: text('updated_at')
      .$defaultFn(() => new Date().toISOString())
      .notNull(),
  },
  (t) => ({
    campusCodeIdx: uniqueIndex('departments_campus_code_idx').on(
      t.campusId,
      t.code,
    ),
  }),
)
