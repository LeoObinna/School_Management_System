/**
 * Typed client for the unauthenticated `/api/v1/public/*` endpoints
 * (Phase 18). Public pages fetch through the composables in
 * `composables/usePublicData.ts` so SSR renders inside the Worker;
 * responses are cached server-side (KV) and via Cache-Control on the
 * endpoints themselves.
 *
 * Plain ofetch is used instead of the route-typed global `$fetch` — the
 * Nitro route registry exceeds TS's instantiation depth (TS2589); the
 * explicit generics keep every payload fully typed.
 */
import { $fetch as ofetch } from 'ofetch'
import type {
  Paginated,
  PublicAcademics,
  PublicAlbum,
  PublicAlbumDetail,
  PublicCmsNavItem,
  PublicCmsPage,
  PublicEvent,
  PublicNewsItem,
  PublicResult,
  PublicSiteSettings,
  PublicStats,
} from '~/shared/types'
import type {
  AdmissionStatusQuery,
  AdmissionStatusResponse,
  ContactMessageCreate,
  ContactMessageResponse,
  PublicApplication,
  PublicApplicationResponse,
  PublicResultQuery,
} from '~/shared/schemas/public'

export function fetchPublicSiteSettings(): Promise<PublicSiteSettings> {
  return ofetch<PublicSiteSettings>('/api/v1/public/school-settings')
}

export function fetchPublicStats(): Promise<PublicStats> {
  return ofetch<PublicStats>('/api/v1/public/stats')
}

// --- 18B content sections ---------------------------------------------------

function listQuery(params: Record<string, string | number>): string {
  const qs = new URLSearchParams(
    Object.entries(params).map(([k, v]) => [k, String(v)]),
  ).toString()
  return qs ? `?${qs}` : ''
}

export function fetchPublicNews(
  page = 1,
  perPage = 12,
): Promise<Paginated<PublicNewsItem>> {
  return ofetch<Paginated<PublicNewsItem>>(
    `/api/v1/public/news${listQuery({ page, perPage })}`,
  )
}

export function fetchPublicNewsItem(id: string): Promise<PublicNewsItem> {
  return ofetch<PublicNewsItem>(`/api/v1/public/news/${id}`)
}

export function fetchPublicEvents(
  when: 'upcoming' | 'past' = 'upcoming',
  page = 1,
  perPage = 12,
): Promise<Paginated<PublicEvent>> {
  return ofetch<Paginated<PublicEvent>>(
    `/api/v1/public/events${listQuery({ when, page, perPage })}`,
  )
}

export function fetchPublicAlbums(
  page = 1,
  perPage = 12,
): Promise<Paginated<PublicAlbum>> {
  return ofetch<Paginated<PublicAlbum>>(
    `/api/v1/public/gallery/albums${listQuery({ page, perPage })}`,
  )
}

export function fetchPublicAlbum(id: string): Promise<PublicAlbumDetail> {
  return ofetch<PublicAlbumDetail>(`/api/v1/public/gallery/albums/${id}`)
}

export function fetchPublicAcademics(): Promise<PublicAcademics> {
  return ofetch<PublicAcademics>('/api/v1/public/academics')
}

// --- Phase 8 CMS pages -------------------------------------------------------

export function fetchPublicCmsPage(slug: string): Promise<PublicCmsPage> {
  return ofetch<PublicCmsPage>(
    `/api/v1/public/pages/${encodeURIComponent(slug)}`,
  )
}

export function fetchPublicCmsNav(): Promise<PublicCmsNavItem[]> {
  return ofetch<{ data: PublicCmsNavItem[] }>('/api/v1/public/pages').then(
    (payload) => payload.data,
  )
}

// --- 18C public forms --------------------------------------------------------

export function submitPublicApplication(
  body: PublicApplication,
): Promise<PublicApplicationResponse> {
  return ofetch<PublicApplicationResponse>(
    '/api/v1/public/admissions/applications',
    { method: 'POST', body },
  )
}

export function fetchPublicApplicationStatus(
  query: AdmissionStatusQuery,
): Promise<AdmissionStatusResponse> {
  const qs = new URLSearchParams(
    Object.entries({ applicationNumber: query.applicationNumber, guardianEmail: query.guardianEmail, guardianPhone: query.guardianPhone })
      .filter(([, v]) => v !== undefined && v !== '')
      .map(([k, v]) => [k, String(v)]),
  ).toString()
  return ofetch<AdmissionStatusResponse>(
    `/api/v1/public/admissions/status?${qs}`,
  )
}

/** Uploads one applicant document; ownership is proven by the same
 * factors as the status check (application number + guardian contact). */
export function uploadPublicAdmissionDocument(input: {
  applicationNumber: string
  guardianEmail?: string
  guardianPhone?: string
  documentType: string
  file: File
}): Promise<{ uploaded: boolean; documentCount: number; status: string }> {
  const form = new FormData()
  form.append('applicationNumber', input.applicationNumber)
  if (input.guardianEmail) form.append('guardianEmail', input.guardianEmail)
  if (input.guardianPhone) form.append('guardianPhone', input.guardianPhone)
  form.append('documentType', input.documentType)
  form.append('file', input.file)
  return ofetch<{ uploaded: boolean; documentCount: number; status: string }>(
    '/api/v1/public/admissions/documents',
    {
      method: 'POST',
      body: form,
    },
  )
}

export function sendPublicContactMessage(
  body: ContactMessageCreate,
): Promise<ContactMessageResponse> {
  return ofetch<ContactMessageResponse>('/api/v1/public/contact', {
    method: 'POST',
    body,
  })
}

// --- 18D result checker ------------------------------------------------------

export function fetchPublicResult(
  query: PublicResultQuery,
): Promise<PublicResult> {
  const qs = new URLSearchParams(
    Object.entries(query).map(([k, v]) => [k, String(v)]),
  ).toString()
  return ofetch<PublicResult>(`/api/v1/public/results?${qs}`)
}
