/**
 * School setup tables (Phase 1 Step 8).
 *
 * `school_calendar_days` makes the school day data, not code: attendance
 * expected-day counts, payroll working days and late-pickup rules all
 * read this table, so a Saturday event or a mid-week public holiday is
 * configured rather than hard-coded.
 *
 * `report_card_templates` versions the layout/section configuration a
 * report card was generated from. Templates are immutable in practice:
 * editing a live template creates a new version so published report
 * cards keep pointing at the exact template they were rendered with.
 */
import {
  sqliteTable,
  text,
  integer,
  uniqueIndex,
  index,
} from 'drizzle-orm/sqlite-core'
import { campuses } from './campus'
import { academicSessions, terms } from './academics'
import { users } from './core'
import { calendarDayKindEnum } from './enums'

// ---------------------------------------------------------------------------
// School calendar
// ---------------------------------------------------------------------------
export const schoolCalendarDays = sqliteTable(
  'school_calendar_days',
  {
    id: text('id')
      .primaryKey()
      .$defaultFn(() => crypto.randomUUID()),
    campusId: text('campus_id')
      .notNull()
      .references(() => campuses.id, { onDelete: 'restrict' }),
    // Optional scope: a calendar day may apply to the whole school
    // (both null), a session, or one term within a session.
    sessionId: text('session_id').references(() => academicSessions.id, {
      onDelete: 'cascade',
    }),
    termId: text('term_id').references(() => terms.id, {
      onDelete: 'cascade',
    }),
    date: text('date').notNull(), // YYYY-MM-DD
    kind: calendarDayKindEnum('kind').default('school_day').notNull(),
    isSchoolDay: integer('is_school_day', { mode: 'boolean' })
      .default(true)
      .notNull(),
    label: text('label'),
    createdById: text('created_by_id').references(() => users.id, {
      onDelete: 'set null',
    }),
    createdAt: text('created_at')
      .$defaultFn(() => new Date().toISOString())
      .notNull(),
    updatedAt: text('updated_at')
      .$defaultFn(() => new Date().toISOString())
      .notNull(),
  },
  (t) => ({
    // One row per campus per date: reposting the same date updates it.
    campusDateIdx: uniqueIndex('school_calendar_days_campus_date_idx').on(
      t.campusId,
      t.date,
    ),
    dateIdx: index('school_calendar_days_date_idx').on(t.date),
  }),
)

// ---------------------------------------------------------------------------
// Report card templates
// ---------------------------------------------------------------------------
export const reportCardTemplates = sqliteTable(
  'report_card_templates',
  {
    id: text('id')
      .primaryKey()
      .$defaultFn(() => crypto.randomUUID()),
    campusId: text('campus_id')
      .notNull()
      .references(() => campuses.id, { onDelete: 'restrict' }),
    name: text('name').notNull(),
    version: integer('version').default(1).notNull(),
    // Validated JSON layout (sections, columns, grading display, remarks)
    // consumed by the report-card renderer. Stored as text because D1 has
    // no JSON column type.
    configJson: text('config_json').default('{}').notNull(),
    isActive: integer('is_active', { mode: 'boolean' })
      .default(true)
      .notNull(),
    createdById: text('created_by_id').references(() => users.id, {
      onDelete: 'set null',
    }),
    createdAt: text('created_at')
      .$defaultFn(() => new Date().toISOString())
      .notNull(),
    updatedAt: text('updated_at')
      .$defaultFn(() => new Date().toISOString())
      .notNull(),
  },
  (t) => ({
    nameVersionIdx: uniqueIndex('report_card_templates_name_version_idx').on(
      t.campusId,
      t.name,
      t.version,
    ),
    activeIdx: index('report_card_templates_active_idx').on(t.isActive),
  }),
)
