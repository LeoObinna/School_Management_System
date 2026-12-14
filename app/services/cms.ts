/**
 * Website CMS API access layer (Phase 8).
 * Centralized — components never call $fetch directly.
 */
import { api } from './api'
import type {
  CmsPageListItem,
  CmsPageVersion,
  Paginated,
} from '~/shared/types'
import type {
  CmsPageCreate,
  CmsPageListQuery,
  CmsPageSchedule,
  CmsPageUpdate,
} from '~/shared/schemas'

type Params = Record<string, string | number | boolean | undefined>

export const cmsApi = {
  list: (params?: Partial<CmsPageListQuery>) =>
    api.get<Paginated<CmsPageListItem>>('/cms/pages', {
      params: params as Params,
    }),
  get: (id: string) => api.get<CmsPageListItem>(`/cms/pages/${id}`),
  create: (body: CmsPageCreate) =>
    api.post<CmsPageListItem>('/cms/pages', body),
  update: (id: string, body: CmsPageUpdate) =>
    api.put<CmsPageListItem>(`/cms/pages/${id}`, body),
  del: (id: string) => api.del<{ deleted: true }>(`/cms/pages/${id}`),
  publish: (id: string) =>
    api.post<CmsPageListItem>(`/cms/pages/${id}/publish`),
  schedule: (id: string, body: CmsPageSchedule) =>
    api.post<CmsPageListItem>(`/cms/pages/${id}/schedule`, body),
  unpublish: (id: string) =>
    api.post<CmsPageListItem>(`/cms/pages/${id}/unpublish`),
  archive: (id: string) =>
    api.post<CmsPageListItem>(`/cms/pages/${id}/archive`),
  versions: (id: string) =>
    api.get<{ data: CmsPageVersion[] }>(`/cms/pages/${id}/versions`),
  restore: (id: string, version: number) =>
    api.post<CmsPageListItem>(
      `/cms/pages/${id}/versions/${version}/restore`,
    ),
}
