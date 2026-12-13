/**
 * School setup validation schemas (Phase 1 Step 8).
 *
 * Covers the school-day calendar and versioned report-card templates.
 * The calendar is data, never a hard-coded weekend rule, and template
 * config is validated here so a malformed layout can never be persisted
 * and later break report-card rendering.
 */
import { z } from 'zod'
import {
  booleanParamSchema,
  dateStringSchema,
  uuidSchema,
} from './common'

// ---------------------------------------------------------------------------
// School calendar days
// ---------------------------------------------------------------------------
export const calendarDayKindSchema = z.enum([
  'school_day',
  'holiday',
  'weekend',
  'exam',
  'event',
  'closure',
])
export type CalendarDayKind = z.infer<typeof calendarDayKindSchema>

/** Upsert one date. Reposting the same date replaces its classification. */
export const calendarDayUpsertSchema = z
  .object({
    campusId: uuidSchema.optional(),
    sessionId: uuidSchema.nullish(),
    termId: uuidSchema.nullish(),
    date: dateStringSchema,
    kind: calendarDayKindSchema.default('school_day'),
    isSchoolDay: z.boolean().optional(),
    label: z.string().trim().max(150).nullish(),
  })
  .refine(
    (d) =>
      d.isSchoolDay === undefined ||
      d.isSchoolDay === (d.kind === 'school_day' || d.kind === 'exam'),
    {
      message: 'isSchoolDay may only be true for school_day or exam dates.',
      path: ['isSchoolDay'],
    },
  )
export type CalendarDayUpsert = z.infer<typeof calendarDayUpsertSchema>

export const calendarDayListQuerySchema = z.object({
  from: dateStringSchema.optional(),
  to: dateStringSchema.optional(),
  sessionId: uuidSchema.optional(),
  termId: uuidSchema.optional(),
  isSchoolDay: booleanParamSchema,
})
export type CalendarDayListQuery = z.infer<typeof calendarDayListQuerySchema>

// ---------------------------------------------------------------------------
// Report card templates
// ---------------------------------------------------------------------------
const templateSectionSchema = z.object({
  key: z.string().trim().min(1).max(50),
  label: z.string().trim().min(1).max(100),
  enabled: z.boolean().default(true),
})

export const reportCardTemplateConfigSchema = z.object({
  sections: z.array(templateSectionSchema).max(20).default([]),
  showPosition: z.boolean().default(true),
  showAttendance: z.boolean().default(true),
  showTeacherRemark: z.boolean().default(true),
  showPrincipalRemark: z.boolean().default(true),
  gradingScaleId: uuidSchema.optional(),
})
export type ReportCardTemplateConfig = z.infer<
  typeof reportCardTemplateConfigSchema
>

export const reportCardTemplateCreateSchema = z.object({
  campusId: uuidSchema.optional(),
  name: z.string().trim().min(1).max(100),
  config: reportCardTemplateConfigSchema,
  isActive: z.boolean().optional(),
})
export type ReportCardTemplateCreate = z.infer<
  typeof reportCardTemplateCreateSchema
>

export const reportCardTemplateUpdateSchema = z
  .object({
    name: z.string().trim().min(1).max(100).optional(),
    config: reportCardTemplateConfigSchema.optional(),
    isActive: z.boolean().optional(),
  })
  .refine((d) => Object.keys(d).length > 0, {
    message: 'No changes provided.',
  })
export type ReportCardTemplateUpdate = z.infer<
  typeof reportCardTemplateUpdateSchema
>

export const reportCardTemplateListQuerySchema = z.object({
  includeInactive: booleanParamSchema,
})
export type ReportCardTemplateListQuery = z.infer<
  typeof reportCardTemplateListQuerySchema
>
