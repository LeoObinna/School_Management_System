/**
 * HR contracts (requirements §6 / §17 / Phase 6).
 *
 * A staff contract is the payroll-facing record of employment. HR drafts
 * it, a different authorised approver activates it, and termination is
 * an explicit auditable transition so approved history is never edited
 * in place. The row points at either a teacher or a non-teaching staff
 * profile, mirroring staff gate logs and leave requests.
 */
import {
  index,
  integer,
  sqliteTable,
  text,
  uniqueIndex,
} from 'drizzle-orm/sqlite-core'
import { users } from './core'
import { staffProfiles, teachers } from './people'
import {
  staffContractStatusEnum,
  staffContractTypeEnum,
  staffGatePersonTypeEnum,
} from './enums'

export const staffContracts = sqliteTable(
  'staff_contracts',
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
    contractNumber: text('contract_number').notNull(),
    contractType: staffContractTypeEnum('contract_type')
      .default('permanent')
      .notNull(),
    jobTitle: text('job_title').notNull(),
    department: text('department'),
    startDate: text('start_date').notNull(),
    endDate: text('end_date'),
    /** Gross salary in minor units (kobo/cents); payroll formats it. */
    salaryAmount: integer('salary_amount').notNull().default(0),
    currency: text('currency').notNull().default('NGN'),
    status: staffContractStatusEnum('status').default('draft').notNull(),
    terms: text('terms'),
    signedAt: text('signed_at'),
    approvedById: text('approved_by_id').references(() => users.id, {
      onDelete: 'set null',
    }),
    approvedAt: text('approved_at'),
    rejectedReason: text('rejected_reason'),
    terminatedAt: text('terminated_at'),
    terminationReason: text('termination_reason'),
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
    numberIdx: uniqueIndex('staff_contracts_number_idx').on(t.contractNumber),
    personIdx: index('staff_contracts_person_idx').on(
      t.personType,
      t.teacherId,
      t.staffProfileId,
    ),
    statusIdx: index('staff_contracts_status_idx').on(t.status),
  }),
)
