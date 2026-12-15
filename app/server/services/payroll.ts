/**
 * Payroll service (Phase 5, §19).
 *
 * Monthly runs and payslips only: no statutory PAYE/pension/NHF tables
 * or rates, by explicit decision. The accountant prepares a run, the
 * owner approves it through the shared approval service, approval
 * issues one payslip per staff member, and paying the run posts the
 * salaries journal in the same batch as the status change.
 *
 * `payroll_runs.period_month` is unique, so the same month can never be
 * run twice (duplicate payroll rejection).
 */
import { and, asc, desc, eq, gte, inArray, isNull, lte, or, sql, type SQL } from 'drizzle-orm'
import {
  payrollItems,
  payrollRuns,
  payslips,
  salaryComponents,
  staffGateLogs,
  staffProfiles,
  staffSalaries,
  teachers,
} from '../../database/schema'
import {
  isUniqueViolation,
  smsConflict,
  smsNotFound,
} from '../utils/http-errors'
import { createApprovalRequest } from './approvals'
import { journalStatements } from './ledger'
import {
  computePayrollItem,
  payrollJournal,
  summarisePayroll,
} from '../../shared/utils/ledger-policy'
import { runBatch, type D1BatchItem, type SmsDb } from '../utils/pagination'
import { toJsonList, toJsonModel } from '../utils/serialize'
import type {
  PayrollGateReconciliation,
  PayrollGateReconciliationRow,
  PayrollItem,
  PayrollRun,
  Payslip,
  SalaryComponent,
  StaffSalary,
} from '../../shared/types'
import type {
  PayrollPay,
  PayrollRunCreate,
  PayrollRunListQuery,
  PayslipListQuery,
  SalaryComponentCreate,
  SalaryComponentUpdate,
  StaffSalaryCreate,
  StaffSalaryListQuery,
  StaffSalaryUpdate,
} from '../../shared/schemas'

async function db(): Promise<SmsDb> {
  return (await import('../utils/db')).db
}

// ---------------------------------------------------------------------------
// Salary components
// ---------------------------------------------------------------------------
export async function listSalaryComponents(): Promise<SalaryComponent[]> {
  const client = await db()
  const rows = await client
    .select()
    .from(salaryComponents)
    .orderBy(asc(salaryComponents.name))
  return toJsonList<SalaryComponent>(rows)
}

export async function createSalaryComponent(
  input: SalaryComponentCreate,
): Promise<SalaryComponent> {
  const client = await db()
  const now = new Date().toISOString()
  const row = {
    id: crypto.randomUUID(),
    name: input.name,
    type: input.type,
    amountKobo: input.amountKobo,
    isActive: input.isActive ?? true,
    description: input.description ?? null,
    createdAt: now,
    updatedAt: now,
  }
  try {
    await client.insert(salaryComponents).values(row)
  } catch (error) {
    if (isUniqueViolation(error)) {
      throw smsConflict('A salary component with this name already exists.')
    }
    throw error
  }
  return toJsonModel<SalaryComponent>(row)
}

export async function updateSalaryComponent(
  id: string,
  input: SalaryComponentUpdate,
): Promise<SalaryComponent> {
  const client = await db()
  const [existing] = await client
    .select({ id: salaryComponents.id })
    .from(salaryComponents)
    .where(eq(salaryComponents.id, id))
    .limit(1)
  if (!existing) throw smsNotFound('Salary component not found.')
  await client
    .update(salaryComponents)
    .set({ ...input, updatedAt: new Date().toISOString() })
    .where(eq(salaryComponents.id, id))
  const [row] = await client
    .select()
    .from(salaryComponents)
    .where(eq(salaryComponents.id, id))
    .limit(1)
  return toJsonModel<SalaryComponent>(row)
}

// ---------------------------------------------------------------------------
// Staff salaries
// ---------------------------------------------------------------------------
export async function listStaffSalaries(
  query: StaffSalaryListQuery,
): Promise<{ data: StaffSalary[]; total: number }> {
  const client = await db()
  const where: SQL[] = []
  if (query.staffProfileId) {
    where.push(eq(staffSalaries.staffProfileId, query.staffProfileId))
  }
  if (query.isActive !== undefined) {
    where.push(eq(staffSalaries.isActive, query.isActive))
  }
  const filter = where.length ? and(...where) : undefined
  const [countRow] = await client
    .select({ n: sql<number>`cast(count(*) as integer)` })
    .from(staffSalaries)
    .where(filter)
  const rows = await client
    .select({
      salary: staffSalaries,
      firstName: staffProfiles.firstName,
      lastName: staffProfiles.lastName,
      staffNumber: staffProfiles.staffNumber,
    })
    .from(staffSalaries)
    .innerJoin(
      staffProfiles,
      eq(staffSalaries.staffProfileId, staffProfiles.id),
    )
    .where(filter)
    .orderBy(desc(staffSalaries.effectiveFrom))
    .limit(500)
  const offset = (query.page - 1) * query.perPage
  return {
    data: rows.slice(offset, offset + query.perPage).map((row) => ({
      ...toJsonModel<StaffSalary>(row.salary),
      staffName: `${row.firstName} ${row.lastName}`,
      staffNumber: row.staffNumber,
    })),
    total: Number(countRow?.n ?? 0),
  }
}

export async function createStaffSalary(
  input: StaffSalaryCreate,
): Promise<StaffSalary> {
  const client = await db()
  const [staff] = await client
    .select({ id: staffProfiles.id })
    .from(staffProfiles)
    .where(eq(staffProfiles.id, input.staffProfileId))
    .limit(1)
  if (!staff) throw smsNotFound('Staff profile not found.')
  const now = new Date().toISOString()
  await client.insert(staffSalaries).values({
    staffProfileId: input.staffProfileId,
    baseSalaryKobo: input.baseSalaryKobo,
    effectiveFrom: input.effectiveFrom,
    effectiveTo: input.effectiveTo ?? null,
    isActive: input.isActive ?? true,
    notes: input.notes ?? null,
    createdAt: now,
    updatedAt: now,
  })
  return getStaffSalaryByStaff(input.staffProfileId)
}

async function getStaffSalaryByStaff(
  staffProfileId: string,
): Promise<StaffSalary> {
  const client = await db()
  const [row] = await client
    .select({
      salary: staffSalaries,
      firstName: staffProfiles.firstName,
      lastName: staffProfiles.lastName,
      staffNumber: staffProfiles.staffNumber,
    })
    .from(staffSalaries)
    .innerJoin(
      staffProfiles,
      eq(staffSalaries.staffProfileId, staffProfiles.id),
    )
    .where(eq(staffSalaries.staffProfileId, staffProfileId))
    .orderBy(desc(staffSalaries.effectiveFrom))
    .limit(1)
  if (!row) throw smsNotFound('Salary record not found.')
  return {
    ...toJsonModel<StaffSalary>(row.salary),
    staffName: `${row.firstName} ${row.lastName}`,
    staffNumber: row.staffNumber,
  }
}

export async function updateStaffSalary(
  id: string,
  input: StaffSalaryUpdate,
): Promise<StaffSalary> {
  const client = await db()
  const [existing] = await client
    .select({ id: staffSalaries.id, staffProfileId: staffSalaries.staffProfileId })
    .from(staffSalaries)
    .where(eq(staffSalaries.id, id))
    .limit(1)
  if (!existing) throw smsNotFound('Salary record not found.')
  await client
    .update(staffSalaries)
    .set({ ...input, updatedAt: new Date().toISOString() })
    .where(eq(staffSalaries.id, id))
  return getStaffSalaryByStaff(existing.staffProfileId)
}

// ---------------------------------------------------------------------------
// Payroll runs
// ---------------------------------------------------------------------------
function monthRange(periodMonth: string): { start: string; end: string } {
  const [year, month] = periodMonth.split('-').map(Number)
  const lastDay = new Date(Date.UTC(year!, month!, 0)).getUTCDate()
  return {
    start: `${periodMonth}-01`,
    end: `${periodMonth}-${String(lastDay).padStart(2, '0')}`,
  }
}

export async function listPayrollRuns(
  query: PayrollRunListQuery,
): Promise<{ data: PayrollRun[]; total: number }> {
  const client = await db()
  const where: SQL[] = []
  if (query.status) where.push(eq(payrollRuns.status, query.status))
  if (query.periodMonth) {
    where.push(eq(payrollRuns.periodMonth, query.periodMonth))
  }
  const filter = where.length ? and(...where) : undefined
  const [countRow] = await client
    .select({ n: sql<number>`cast(count(*) as integer)` })
    .from(payrollRuns)
    .where(filter)
  const rows = await client
    .select()
    .from(payrollRuns)
    .where(filter)
    .orderBy(desc(payrollRuns.periodMonth))
    .limit(200)
  const offset = (query.page - 1) * query.perPage
  return {
    data: toJsonList<PayrollRun>(rows.slice(offset, offset + query.perPage)),
    total: Number(countRow?.n ?? 0),
  }
}

export async function listPayrollItems(
  runId: string,
): Promise<PayrollItem[]> {
  const client = await db()
  const rows = await client
    .select({
      item: payrollItems,
      firstName: staffProfiles.firstName,
      lastName: staffProfiles.lastName,
      staffNumber: staffProfiles.staffNumber,
    })
    .from(payrollItems)
    .innerJoin(
      staffProfiles,
      eq(payrollItems.staffProfileId, staffProfiles.id),
    )
    .where(eq(payrollItems.runId, runId))
    .orderBy(asc(staffProfiles.lastName))
  return rows.map((row) => ({
    ...toJsonModel<PayrollItem>(row.item),
    staffName: `${row.firstName} ${row.lastName}`,
    staffNumber: row.staffNumber,
  }))
}

/**
 * Payroll-to-gate reconciliation for one monthly run.
 *
 * Each salaried staff member should have gate attendance in the pay
 * period. This report lists salaried staff with no gate records (paid
 * without attendance) and staff who scanned at the gate but are not on
 * the run (attendance without pay) so the accountant can investigate
 * before the run is approved. Gate scans recorded against a teacher
 * record are resolved through the shared user account.
 */
export async function payrollGateReconciliation(
  runId: string,
): Promise<PayrollGateReconciliation> {
  const client = await db()
  const run = await loadRun(client, runId)
  const [year, month] = run.periodMonth.split('-').map(Number)
  const monthStart = new Date(Date.UTC(year!, month! - 1, 1))
  const monthEnd = new Date(Date.UTC(year!, month!, 0))
  const startIso = `${monthStart.toISOString().slice(0, 10)}T00:00:00.000Z`
  const endIso = `${monthEnd.toISOString().slice(0, 10)}T23:59:59.999Z`

  const items = await listPayrollItems(runId)
  const itemByStaff = new Map(items.map((item) => [item.staffProfileId, item]))

  const logs = await client
    .select({
      staffProfileId: staffGateLogs.staffProfileId,
      teacherId: staffGateLogs.teacherId,
      occurredAt: staffGateLogs.occurredAt,
    })
    .from(staffGateLogs)
    .where(
      and(
        gte(staffGateLogs.occurredAt, startIso),
        lte(staffGateLogs.occurredAt, endIso),
      ),
    )

  // Teacher gate scans only carry a teacher id; map it to the staff
  // profile through the user account both records share.
  const teacherIds = [
    ...new Set(logs.map((log) => log.teacherId).filter(Boolean) as string[]),
  ]
  const teacherUserIds = new Map<string, string | null>()
  if (teacherIds.length > 0) {
    const rows = await client
      .select({ id: teachers.id, userId: teachers.userId })
      .from(teachers)
      .where(inArray(teachers.id, teacherIds))
    for (const row of rows) teacherUserIds.set(row.id, row.userId)
  }
  const userIds = [
    ...new Set(
      [...teacherUserIds.values()].filter(Boolean) as string[],
    ),
  ]
  const profileByUser = new Map<string, string>()
  if (userIds.length > 0) {
    const rows = await client
      .select({ id: staffProfiles.id, userId: staffProfiles.userId })
      .from(staffProfiles)
      .where(inArray(staffProfiles.userId, userIds))
    for (const row of rows) {
      if (row.userId) profileByUser.set(row.userId, row.id)
    }
  }

  const daysByProfile = new Map<string, Set<string>>()
  const addDay = (profileId: string, day: string) => {
    const days = daysByProfile.get(profileId) ?? new Set<string>()
    days.add(day)
    daysByProfile.set(profileId, days)
  }
  for (const log of logs) {
    const day = log.occurredAt.slice(0, 10)
    if (log.staffProfileId) {
      addDay(log.staffProfileId, day)
      continue
    }
    if (log.teacherId) {
      const userId = teacherUserIds.get(log.teacherId)
      const profileId = userId ? profileByUser.get(userId) : undefined
      if (profileId) addDay(profileId, day)
    }
  }

  const rows: PayrollGateReconciliationRow[] = items.map((item) => {
    const gateDays = daysByProfile.get(item.staffProfileId)?.size ?? 0
    return {
      staffProfileId: item.staffProfileId,
      staffName: item.staffName ?? '',
      staffNumber: item.staffNumber ?? '',
      netKobo: item.netKobo,
      gateDays,
      flagged: gateDays === 0,
    }
  })

  const gateOnlyIds = [...daysByProfile.keys()].filter(
    (profileId) => !itemByStaff.has(profileId),
  )
  const gateOnly: PayrollGateReconciliationRow[] = []
  if (gateOnlyIds.length > 0) {
    const profiles = await client
      .select({
        id: staffProfiles.id,
        firstName: staffProfiles.firstName,
        lastName: staffProfiles.lastName,
        staffNumber: staffProfiles.staffNumber,
      })
      .from(staffProfiles)
      .where(inArray(staffProfiles.id, gateOnlyIds))
    for (const profile of profiles) {
      gateOnly.push({
        staffProfileId: profile.id,
        staffName: `${profile.firstName} ${profile.lastName}`,
        staffNumber: profile.staffNumber,
        netKobo: 0,
        gateDays: daysByProfile.get(profile.id)?.size ?? 0,
        flagged: true,
      })
    }
  }

  return {
    runId,
    periodMonth: run.periodMonth,
    monthStart: monthStart.toISOString().slice(0, 10),
    monthEnd: monthEnd.toISOString().slice(0, 10),
    items: rows,
    gateOnly,
    missingGateRecords: rows.filter((row) => row.flagged).length,
    unpaidGateActivity: gateOnly.length,
  }
}

export async function getPayrollRun(id: string): Promise<PayrollRun> {
  const client = await db()
  const [row] = await client
    .select()
    .from(payrollRuns)
    .where(eq(payrollRuns.id, id))
    .limit(1)
  if (!row) throw smsNotFound('Payroll run not found.')
  return {
    ...toJsonModel<PayrollRun>(row),
    items: await listPayrollItems(id),
  }
}

async function loadRun(
  client: SmsDb,
  id: string,
): Promise<typeof payrollRuns.$inferSelect> {
  const [row] = await client
    .select()
    .from(payrollRuns)
    .where(eq(payrollRuns.id, id))
    .limit(1)
  if (!row) throw smsNotFound('Payroll run not found.')
  return row
}

/**
 * Creates a monthly run from the effective salary records. A second run
 * for the same month is rejected by the unique period index.
 */
export async function createPayrollRun(
  input: PayrollRunCreate,
  actorUserId: string,
): Promise<PayrollRun> {
  const client = await db()
  const { start, end } = monthRange(input.periodMonth)

  const salaries = await client
    .select({
      staffProfileId: staffSalaries.staffProfileId,
      baseSalaryKobo: staffSalaries.baseSalaryKobo,
    })
    .from(staffSalaries)
    .where(
      and(
        eq(staffSalaries.isActive, true),
        lte(staffSalaries.effectiveFrom, end),
        or(
          isNull(staffSalaries.effectiveTo),
          gte(staffSalaries.effectiveTo, start),
        ),
      ),
    )
    .orderBy(asc(staffSalaries.staffProfileId))
  if (salaries.length === 0) {
    throw smsConflict(
      'No active salary records cover this payroll period. Add staff salaries first.',
    )
  }

  const components = await client
    .select({
      type: salaryComponents.type,
      amountKobo: salaryComponents.amountKobo,
    })
    .from(salaryComponents)
    .where(eq(salaryComponents.isActive, true))
  const allowancesKobo = components
    .filter((component) => component.type === 'earning')
    .reduce((sum, component) => sum + component.amountKobo, 0)
  const deductionComponents = components
    .filter((component) => component.type === 'deduction')
    .reduce((sum, component) => sum + component.amountKobo, 0)

  const items = salaries.map((salary) => {
    const totals = computePayrollItem({
      baseKobo: salary.baseSalaryKobo,
      allowancesKobo,
      deductionsKobo: deductionComponents,
    })
    return { staffProfileId: salary.staffProfileId, ...totals }
  })
  const runTotals = summarisePayroll(items)

  const id = crypto.randomUUID()
  const now = new Date().toISOString()
  try {
    await runBatch(client, [
      client.insert(payrollRuns).values({
        id,
        periodMonth: input.periodMonth,
        sessionId: input.sessionId ?? null,
        status: 'draft',
        grossKobo: runTotals.grossKobo,
        deductionsKobo: runTotals.deductionsKobo,
        netKobo: runTotals.netKobo,
        notes: input.notes ?? null,
        createdById: actorUserId,
        createdAt: now,
        updatedAt: now,
      }),
      ...items.map((item) =>
        client.insert(payrollItems).values({
          runId: id,
          staffProfileId: item.staffProfileId,
          baseKobo: item.baseKobo,
          allowancesKobo: item.allowancesKobo,
          deductionsKobo: item.deductionsKobo,
          netKobo: item.netKobo,
          createdAt: now,
        }),
      ),
    ])
  } catch (error) {
    if (isUniqueViolation(error)) {
      throw smsConflict(
        `A payroll run for ${input.periodMonth} already exists.`,
      )
    }
    throw error
  }
  return getPayrollRun(id)
}

/** Submits the run for the owner's approval. */
export async function submitPayrollRun(
  id: string,
  actorUserId: string,
): Promise<PayrollRun> {
  const client = await db()
  const run = await loadRun(client, id)
  if (run.status !== 'draft' && run.status !== 'cancelled') {
    throw smsConflict(
      `Only draft payroll runs can be submitted (current: ${run.status}).`,
    )
  }
  const approval = await createApprovalRequest(
    {
      resourceType: 'payroll_run',
      resourceId: id,
      requestKind: 'payroll_approval',
      payload: {
        runId: id,
        periodMonth: run.periodMonth,
        netKobo: run.netKobo,
      },
      approverRoleSlugs: ['owner'],
    },
    actorUserId,
  )
  const now = new Date().toISOString()
  await client
    .update(payrollRuns)
    .set({
      status: 'submitted',
      approvalRequestId: approval.id,
      submittedById: actorUserId,
      submittedAt: now,
      updatedAt: now,
    })
    .where(eq(payrollRuns.id, id))
  return getPayrollRun(id)
}

/**
 * Applies the owner's decision. Approval also issues one payslip per
 * payroll item, so a payslip can never exist for an unapproved run.
 */
export async function applyPayrollDecision(
  id: string,
  status: 'approved' | 'rejected',
  decidedById: string | null,
  notes: string | null,
): Promise<void> {
  const client = await db()
  const run = await loadRun(client, id)
  if (run.status !== 'submitted') return
  const now = new Date().toISOString()

  if (status === 'rejected') {
    // A rejected run returns to draft so the accountant can correct and
    // resubmit; the decision trail lives in `approval_requests`.
    await client
      .update(payrollRuns)
      .set({
        status: 'draft',
        notes: notes ?? run.notes,
        approvalRequestId: null,
        submittedById: null,
        submittedAt: null,
        updatedAt: now,
      })
      .where(eq(payrollRuns.id, id))
    return
  }

  const items = await client
    .select()
    .from(payrollItems)
    .where(eq(payrollItems.runId, id))
    .orderBy(asc(payrollItems.staffProfileId))
  const statements: D1BatchItem[] = [
    client
      .update(payrollRuns)
      .set({
        status: 'approved',
        approvedById: decidedById,
        approvedAt: now,
        updatedAt: now,
      })
      .where(eq(payrollRuns.id, id)),
    ...items.map((item, index) =>
      client.insert(payslips).values({
        payslipNumber: `PS-${run.periodMonth}-${String(index + 1).padStart(4, '0')}`,
        runId: id,
        payrollItemId: item.id,
        staffProfileId: item.staffProfileId,
        grossKobo: item.baseKobo + item.allowancesKobo,
        deductionsKobo: item.deductionsKobo,
        netKobo: item.netKobo,
        status: 'issued',
        issuedById: decidedById,
        issuedAt: now,
        createdAt: now,
      }),
    ),
  ]
  await runBatch(client, statements)
}

/**
 * Pays an approved run: the status change and the salaries journal are
 * written together, so a paid run always has its double entry.
 */
export async function payPayrollRun(
  id: string,
  input: PayrollPay,
  actorUserId: string,
): Promise<PayrollRun> {
  const client = await db()
  const run = await loadRun(client, id)
  if (run.status !== 'approved') {
    throw smsConflict(
      `Only approved payroll runs can be paid (current: ${run.status}).`,
    )
  }
  const now = new Date().toISOString()
  const { statements } = journalStatements(client, {
    idempotencyKey: `payroll:${id}:paid`,
    sourceType: 'payroll',
    sourceId: id,
    memo: `Payroll ${run.periodMonth}`,
    postedById: actorUserId,
    postedAt: now,
    lines: payrollJournal(
      run.netKobo,
      input.method,
      `Payroll ${run.periodMonth}`,
    ),
  })
  await runBatch(client, [
    client
      .update(payrollRuns)
      .set({
        status: 'paid',
        paidAt: now,
        paidById: actorUserId,
        paymentMethod: input.method,
        updatedAt: now,
      })
      .where(eq(payrollRuns.id, id)),
    ...statements,
  ])
  return getPayrollRun(id)
}

// ---------------------------------------------------------------------------
// Payslips
// ---------------------------------------------------------------------------
export async function listPayslips(
  query: PayslipListQuery,
): Promise<{ data: Payslip[]; total: number }> {
  const client = await db()
  const where: SQL[] = []
  if (query.runId) where.push(eq(payslips.runId, query.runId))
  if (query.staffProfileId) {
    where.push(eq(payslips.staffProfileId, query.staffProfileId))
  }
  const filter = where.length ? and(...where) : undefined
  const [countRow] = await client
    .select({ n: sql<number>`cast(count(*) as integer)` })
    .from(payslips)
    .where(filter)
  const rows = await client
    .select({
      payslip: payslips,
      firstName: staffProfiles.firstName,
      lastName: staffProfiles.lastName,
      periodMonth: payrollRuns.periodMonth,
    })
    .from(payslips)
    .innerJoin(staffProfiles, eq(payslips.staffProfileId, staffProfiles.id))
    .innerJoin(payrollRuns, eq(payslips.runId, payrollRuns.id))
    .where(filter)
    .orderBy(desc(payrollRuns.periodMonth), asc(staffProfiles.lastName))
    .limit(500)
  const offset = (query.page - 1) * query.perPage
  return {
    data: rows.slice(offset, offset + query.perPage).map((row) => ({
      ...toJsonModel<Payslip>(row.payslip),
      staffName: `${row.firstName} ${row.lastName}`,
      periodMonth: row.periodMonth,
    })),
    total: Number(countRow?.n ?? 0),
  }
}

export async function getPayslip(id: string): Promise<Payslip> {
  const client = await db()
  const [row] = await client
    .select({
      payslip: payslips,
      firstName: staffProfiles.firstName,
      lastName: staffProfiles.lastName,
      periodMonth: payrollRuns.periodMonth,
    })
    .from(payslips)
    .innerJoin(staffProfiles, eq(payslips.staffProfileId, staffProfiles.id))
    .innerJoin(payrollRuns, eq(payslips.runId, payrollRuns.id))
    .where(eq(payslips.id, id))
    .limit(1)
  if (!row) throw smsNotFound('Payslip not found.')
  return {
    ...toJsonModel<Payslip>(row.payslip),
    staffName: `${row.firstName} ${row.lastName}`,
    periodMonth: row.periodMonth,
  }
}
