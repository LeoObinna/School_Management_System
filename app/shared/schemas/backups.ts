/**
 * Backup run schemas (Phase 9).
 *
 * Starting a backup takes no payload beyond an optional operator note;
 * the drill is a parameterless POST on a run id.
 */
import { z } from 'zod'
import { paginationQuerySchema, uuidSchema } from './common'

export const BACKUP_RUN_STATUS_VALUES = [
  'completed',
  'verified',
  'failed',
] as const
export type BackupRunStatusValue = (typeof BACKUP_RUN_STATUS_VALUES)[number]

export const BACKUP_TRIGGER_VALUES = ['manual', 'scheduled'] as const
export type BackupTriggerValue = (typeof BACKUP_TRIGGER_VALUES)[number]

export const backupRunStatusSchema = z.enum(BACKUP_RUN_STATUS_VALUES)
export const backupTriggerSchema = z.enum(BACKUP_TRIGGER_VALUES)

export const backupCreateSchema = z.object({
  note: z.string().trim().max(500).nullable().optional(),
})
export type BackupCreate = z.infer<typeof backupCreateSchema>

export const backupListQuerySchema = paginationQuerySchema.extend({
  status: backupRunStatusSchema.optional(),
})
export type BackupListQuery = z.infer<typeof backupListQuerySchema>

export const backupIdParamSchema = z.object({ id: uuidSchema })
