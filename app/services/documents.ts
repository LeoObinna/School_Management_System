/**
 * Documents API access layer (Phase 14B).
 * Centralized — components never call $fetch directly.
 */
import { api } from './api'
import type {
  DocumentAccessLogEntry,
  DocumentConsent,
  DocumentListItem,
  DocumentPurgeOutcome,
  DocumentSignedUrl,
  DocumentVersion,
} from '~/shared/types'
import type {
  DocumentConsentInput,
  DocumentCreate,
  DocumentListQuery,
  DocumentRetentionUpdate,
  DocumentUpdate,
} from '~/shared/schemas'

type Params = Record<string, string | number | boolean | undefined>

export const documentsApi = {
  list: (params?: Partial<DocumentListQuery>) =>
    api.get<{ data: DocumentListItem[] }>('/documents', {
      params: params as Params,
    }),
  get: (id: string) => api.get<DocumentListItem>(`/documents/${id}`),
  create: (form: FormData) =>
    api.post<DocumentListItem>('/documents', form),
  update: (id: string, body: DocumentUpdate) =>
    api.put<DocumentListItem>(`/documents/${id}`, body),
  remove: (id: string) => api.del<{ ok: boolean }>(`/documents/${id}`),

  // Lifecycle (requirements §7.2)
  submit: (id: string) =>
    api.post<DocumentListItem>(`/documents/${id}/submit`, {}),
  approve: (id: string, publish = false) =>
    api.post<DocumentListItem>(`/documents/${id}/approve`, { publish }),
  reject: (id: string, reason: string) =>
    api.post<DocumentListItem>(`/documents/${id}/reject`, { reason }),
  archive: (id: string) =>
    api.post<DocumentListItem>(`/documents/${id}/archive`, {}),
  newVersion: (id: string, form: FormData) =>
    api.post<DocumentListItem>(`/documents/${id}/new-version`, form),
  /** Authorized download URL (the endpoint streams bytes inline/attachment). */
  downloadUrl: (id: string) =>
    `${useRuntimeConfig().public.apiBaseUrl}/documents/${id}/download`,

  /** Documents inside the expiry/renewal window (§7). */
  expiring: (days?: number) =>
    api.get<{ data: DocumentListItem[] }>('/documents/expiring', {
      params: days ? { days } : undefined,
    }),
  processExpiry: () =>
    api.post<{ markedExpired: number; remindersSent: number }>(
      '/documents/process-expiry',
      {},
    ),

  // Phase 7 — versions, access audit, retention, consent, signed links
  versions: (id: string) =>
    api.get<{ data: DocumentVersion[] }>(`/documents/${id}/versions`),
  accessLog: (id: string, limit?: number) =>
    api.get<{ data: DocumentAccessLogEntry[] }>(
      `/documents/${id}/access-log`,
      { params: limit ? { limit } : undefined },
    ),
  setRetention: (id: string, body: DocumentRetentionUpdate) =>
    api.put<DocumentListItem>(`/documents/${id}/retention`, body),
  consents: (id: string) =>
    api.get<{ data: DocumentConsent[] }>(`/documents/${id}/consent`),
  setConsent: (id: string, body: DocumentConsentInput) =>
    api.post<DocumentConsent>(`/documents/${id}/consent`, body),
  signedUrl: (id: string, ttlSeconds?: number) =>
    api.post<DocumentSignedUrl>(`/documents/${id}/signed-url`, {
      ttlSeconds,
    }),
  purge: () =>
    api.post<DocumentPurgeOutcome>('/documents/purge', {}),
}

export type { DocumentCreate }
