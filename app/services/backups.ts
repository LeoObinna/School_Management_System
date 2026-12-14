/**
 * Backup run API access layer (Phase 9).
 * Centralized — components never call $fetch directly.
 */
import { api } from './api'
import type {
  BackupDrillEvidence,
  BackupRun,
  Paginated,
} from '~/shared/types'
import type { BackupCreate, BackupListQuery } from '~/shared/schemas'

type Params = Record<string, string | number | boolean | undefined>

export const backupsApi = {
  list: (params?: Partial<BackupListQuery>) =>
    api.get<Paginated<BackupRun>>('/backups', { params: params as Params }),
  create: (body: BackupCreate = {}) =>
    api.post<BackupRun>('/backups', body),
  drill: (id: string) =>
    api.post<BackupDrillEvidence>(`/backups/${id}/drill`),
}
