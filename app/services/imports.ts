/**
 * Staged import API access layer (Phase 9).
 * Centralized — components never call $fetch directly.
 */
import { api } from './api'
import type {
  ImportErrorReport,
  ImportJob,
  ImportJobDetail,
  Paginated,
} from '~/shared/types'
import type { ImportJobCreate, ImportJobListQuery } from '~/shared/schemas'

type Params = Record<string, string | number | boolean | undefined>

export const importsApi = {
  list: (params?: Partial<ImportJobListQuery>) =>
    api.get<Paginated<ImportJob>>('/imports', { params: params as Params }),
  get: (id: string) => api.get<ImportJobDetail>(`/imports/${id}`),
  create: (body: ImportJobCreate) =>
    api.post<ImportJobDetail>('/imports', body),
  commit: (id: string) =>
    api.post<ImportJobDetail>(`/imports/${id}/commit`),
  rollback: (id: string) =>
    api.post<ImportJobDetail>(`/imports/${id}/rollback`),
  errors: (id: string) =>
    api.get<ImportErrorReport>(`/imports/${id}/errors`),
}
