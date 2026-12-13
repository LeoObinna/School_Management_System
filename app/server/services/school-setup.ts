/**
 * School setup services (Phase 1 Step 8).
 *
 * The school-day calendar and versioned report-card templates. Both are
 * configuration, not policy: attendance/payroll read the calendar rows
 * instead of assuming Monday–Friday, and a report card keeps pointing at
 * the template version it was rendered with.
 */
import { and, asc, eq, gte, lte, max, type SQL } from 'drizzle-orm'
import { schoolCalendarDays, reportCardTemplates } from '../../database/schema'
import { DEFAULT_CAMPUS_ID } from '../../database/schema/campus'
import type {
  CalendarDayListQuery,
  CalendarDayUpsert,
  ReportCardTemplateCreate,
  ReportCardTemplateListQuery,
  ReportCardTemplateUpdate,
} from '../../shared/schemas'
import type {
  ReportCardTemplate,
  ReportCardTemplateConfig,
  SchoolCalendarDay,
} from '../../shared/types'
import { smsConflict, smsNotFound } from '../utils/http-errors'
import type { SmsDb } from '../utils/pagination'
import { toJsonModel } from '../utils/serialize'

async function db(): Promise<SmsDb> {
  return (await import('../utils/db')).db
}

// ---------------------------------------------------------------------------
// School calendar
// ---------------------------------------------------------------------------

/** A school day is an instructional day; exam days count as well. */
function defaultIsSchoolDay(kind: CalendarDayUpsert['kind']): boolean {
  return kind === 'school_day' || kind === 'exam'
}

/**
 * Lists calendar rows in date order. The range is bounded by the caller
 * (a term/session window), so no pagination envelope is needed; a 1000
 * row cap protects the response from an unbounded full-history query.
 */
export async function listCalendarDays(
  query: CalendarDayListQuery,
): Promise<SchoolCalendarDay[]> {
  const client = await db()
  const where: SQL[] = []
  if (query.from) {
    where.push(gte(schoolCalendarDays.date, query.from))
  }
  if (query.to) {
    where.push(lte(schoolCalendarDays.date, query.to))
  }
  if (query.sessionId) {
    where.push(eq(schoolCalendarDays.sessionId, query.sessionId))
  }
  if (query.termId) {
    where.push(eq(schoolCalendarDays.termId, query.termId))
  }
  if (query.isSchoolDay !== undefined) {
    where.push(eq(schoolCalendarDays.isSchoolDay, query.isSchoolDay))
  }
  const rows = await client
    .select()
    .from(schoolCalendarDays)
    .where(where.length > 0 ? and(...where) : undefined)
    .orderBy(asc(schoolCalendarDays.date))
    .limit(1000)
  return rows as SchoolCalendarDay[]
}

/**
 * Upserts one campus date. The unique `(campus_id, date)` index makes
 * reposting idempotent: a holiday correction replaces the prior row
 * rather than duplicating it.
 */
export async function upsertCalendarDay(
  input: CalendarDayUpsert,
  userId: string,
): Promise<SchoolCalendarDay> {
  const client = await db()
  const campusId = input.campusId ?? DEFAULT_CAMPUS_ID
  const now = new Date().toISOString()
  const [row] = await client
    .insert(schoolCalendarDays)
    .values({
      campusId,
      sessionId: input.sessionId ?? null,
      termId: input.termId ?? null,
      date: input.date,
      kind: input.kind,
      isSchoolDay: input.isSchoolDay ?? defaultIsSchoolDay(input.kind),
      label: input.label ?? null,
      createdById: userId,
      createdAt: now,
      updatedAt: now,
    })
    .onConflictDoUpdate({
      target: [schoolCalendarDays.campusId, schoolCalendarDays.date],
      set: {
        sessionId: input.sessionId ?? null,
        termId: input.termId ?? null,
        kind: input.kind,
        isSchoolDay: input.isSchoolDay ?? defaultIsSchoolDay(input.kind),
        label: input.label ?? null,
        updatedAt: now,
      },
    })
    .returning()
  return toJsonModel<SchoolCalendarDay>(row)
}

export async function deleteCalendarDay(id: string): Promise<void> {
  const client = await db()
  const [row] = await client
    .delete(schoolCalendarDays)
    .where(eq(schoolCalendarDays.id, id))
    .returning({ id: schoolCalendarDays.id })
  if (!row) {
    throw smsNotFound('Calendar day not found.')
  }
}

// ---------------------------------------------------------------------------
// Report-card templates
// ---------------------------------------------------------------------------

function serializeConfig(config: ReportCardTemplateConfig): string {
  return JSON.stringify(config)
}

function parseConfig(raw: string): ReportCardTemplateConfig {
  try {
    return JSON.parse(raw) as ReportCardTemplateConfig
  } catch {
    // Stored config is validated on write; a corrupt row must not take
    // the list endpoint down, so fall back to an empty layout.
    return {
      sections: [],
      showPosition: true,
      showAttendance: true,
      showTeacherRemark: true,
      showPrincipalRemark: true,
    }
  }
}

interface TemplateRow {
  id: string
  campusId: string
  name: string
  version: number
  configJson: string
  isActive: boolean
  createdById: string | null
  createdAt: string
  updatedAt: string
}

function toTemplate(row: TemplateRow | undefined): ReportCardTemplate {
  if (!row) {
    // D1 `returning()` always yields the written row; an empty result
    // means the statement did not apply and must not be reported as success.
    throw new Error('Report card template write returned no row.')
  }
  return {
    id: row.id,
    campusId: row.campusId,
    name: row.name,
    version: row.version,
    config: parseConfig(row.configJson),
    isActive: row.isActive,
    createdById: row.createdById,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  }
}

export async function listReportCardTemplates(
  query: ReportCardTemplateListQuery,
): Promise<ReportCardTemplate[]> {
  const client = await db()
  const where = query.includeInactive
    ? undefined
    : eq(reportCardTemplates.isActive, true)
  const rows = await client
    .select()
    .from(reportCardTemplates)
    .where(where)
    .orderBy(
      asc(reportCardTemplates.name),
      asc(reportCardTemplates.version),
    )
  return rows.map((row) => toTemplate(row))
}

/**
 * Creates version 1 of a template name, or the next version when the
 * name already exists (versions are never overwritten).
 */
export async function createReportCardTemplate(
  input: ReportCardTemplateCreate,
  userId: string,
): Promise<ReportCardTemplate> {
  const client = await db()
  const campusId = input.campusId ?? DEFAULT_CAMPUS_ID
  const [latest] = await client
    .select({ version: max(reportCardTemplates.version) })
    .from(reportCardTemplates)
    .where(
      and(
        eq(reportCardTemplates.campusId, campusId),
        eq(reportCardTemplates.name, input.name),
      ),
    )
  const nextVersion = (latest?.version ?? 0) + 1
  const now = new Date().toISOString()
  const [row] = await client
    .insert(reportCardTemplates)
    .values({
      campusId,
      name: input.name,
      version: nextVersion,
      configJson: serializeConfig(input.config),
      isActive: input.isActive ?? true,
      createdById: userId,
      createdAt: now,
      updatedAt: now,
    })
    .returning()
  return toTemplate(row)
}

/**
 * Updates a template. Changing the layout of an active template creates
 * a new version and deactivates the old one, so already-rendered report
 * cards keep referring to the config they were produced from. Renaming
 * or (de)activating edits the row in place.
 */
export async function updateReportCardTemplate(
  id: string,
  input: ReportCardTemplateUpdate,
  userId: string,
): Promise<ReportCardTemplate> {
  const client = await db()
  const [existing] = await client
    .select()
    .from(reportCardTemplates)
    .where(eq(reportCardTemplates.id, id))
    .limit(1)
  if (!existing) {
    throw smsNotFound('Report card template not found.')
  }
  const now = new Date().toISOString()

  if (input.config && existing.isActive) {
    const [latest] = await client
      .select({ version: max(reportCardTemplates.version) })
      .from(reportCardTemplates)
      .where(
        and(
          eq(reportCardTemplates.campusId, existing.campusId),
          eq(reportCardTemplates.name, input.name ?? existing.name),
        ),
      )
    try {
      const [created] = await client
        .insert(reportCardTemplates)
        .values({
          campusId: existing.campusId,
          name: input.name ?? existing.name,
          version: (latest?.version ?? existing.version) + 1,
          configJson: serializeConfig(input.config),
          isActive: input.isActive ?? true,
          createdById: userId,
          createdAt: now,
          updatedAt: now,
        })
        .returning()
      await client
        .update(reportCardTemplates)
        .set({ isActive: false, updatedAt: now })
        .where(eq(reportCardTemplates.id, existing.id))
      return toTemplate(created)
    } catch (e) {
      if (e instanceof Error && /UNIQUE|unique/i.test(e.message)) {
        throw smsConflict('A template with this name and version already exists.')
      }
      throw e
    }
  }

  const [row] = await client
    .update(reportCardTemplates)
    .set({
      ...(input.name !== undefined ? { name: input.name } : {}),
      ...(input.config ? { configJson: serializeConfig(input.config) } : {}),
      ...(input.isActive !== undefined ? { isActive: input.isActive } : {}),
      updatedAt: now,
    })
    .where(eq(reportCardTemplates.id, id))
    .returning()
  return toTemplate(row)
}
