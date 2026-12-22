/**
 * Staged import schemas (Phase 9).
 *
 * Upload is JSON (`filename` + raw `csv` text) rather than multipart:
 * the admin UI reads the chosen file in the browser and posts the text,
 * so no temporary object is written before validation.
 */
import { z } from 'zod'
import { paginationQuerySchema, uuidSchema } from './common'

export const IMPORT_JOB_STATUS_VALUES = [
  'validated',
  'committed',
  'rolled_back',
  'failed',
] as const
export type ImportJobStatusValue = (typeof IMPORT_JOB_STATUS_VALUES)[number]

export const IMPORT_ROW_STATUS_VALUES = [
  'valid',
  'error',
  'committed',
  'rolled_back',
] as const
export type ImportRowStatusValue = (typeof IMPORT_ROW_STATUS_VALUES)[number]

export const importJobStatusSchema = z.enum(IMPORT_JOB_STATUS_VALUES)
export const importRowStatusSchema = z.enum(IMPORT_ROW_STATUS_VALUES)

/** Matches STUDENT_IMPORT_MAX_BYTES on the server. */
export const IMPORT_CSV_MAX_CHARS = 1_000_000

export const importJobCreateSchema = z.object({
  filename: z.string().trim().min(1).max(255),
  csv: z.string().min(1).max(IMPORT_CSV_MAX_CHARS),
  note: z.string().trim().max(500).nullable().optional(),
  // Where pupils with a class are placed; the current session and term
  // when left out.
  sessionId: uuidSchema.optional(),
  termId: uuidSchema.optional(),
})
export type ImportJobCreate = z.infer<typeof importJobCreateSchema>

export const importJobListQuerySchema = paginationQuerySchema.extend({
  status: importJobStatusSchema.optional(),
})
export type ImportJobListQuery = z.infer<typeof importJobListQuerySchema>

export const importJobIdParamSchema = z.object({ id: uuidSchema })
