/**
 * Staff substitution (Student safety & operations).
 *
 * When a teacher or staff member is absent, an admin records who covers
 * the class or duty. The substitute must be an existing teacher and
 * cannot be double-booked on the same date. Status transitions are
 * planned → confirmed → completed, with cancellation allowed before
 * completion.
 */
import {
  index,
  sqliteTable,
  text,
} from 'drizzle-orm/sqlite-core'
import { users } from './core'
import { classes } from './academics'
import { staffProfiles, teachers } from './people'
import {
  staffGatePersonTypeEnum,
  substitutionStatusEnum,
} from './enums'

export const staffSubstitutions = sqliteTable(
  'staff_substitutions',
  {
    id: text('id')
      .primaryKey()
      .$defaultFn(() => crypto.randomUUID()),
    personType: staffGatePersonTypeEnum('person_type').notNull(),
    teacherId: text('teacher_id').references(() => teachers.id, {
      onDelete: 'cascade',
    }),
    staffProfileId: text('staff_profile_id').references(
      () => staffProfiles.id,
      { onDelete: 'cascade' },
    ),
    substituteTeacherId: text('substitute_teacher_id')
      .notNull()
      .references(() => teachers.id, { onDelete: 'restrict' }),
    date: text('date').notNull(),
    classId: text('class_id').references(() => classes.id, {
      onDelete: 'set null',
    }),
    reason: text('reason'),
    status: substitutionStatusEnum('status').default('planned').notNull(),
    notes: text('notes'),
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
    dateIdx: index('staff_substitutions_date_idx').on(t.date, t.status),
    substituteIdx: index('staff_substitutions_substitute_idx').on(
      t.substituteTeacherId,
      t.date,
    ),
    absentIdx: index('staff_substitutions_absent_idx').on(
      t.personType,
      t.teacherId,
      t.staffProfileId,
    ),
  }),
)
