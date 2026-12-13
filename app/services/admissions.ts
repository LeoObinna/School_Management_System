/**
 * Admissions API access layer (README §20, Phase 9).
 * Centralized — components never call $fetch directly.
 */
import { api } from './api'
import type {
  AdmissionApplicationDetail,
  AdmissionApplicationListItem,
  AdmissionEnrollResult,
  AdmissionGuardian,
  AdmissionIdCard,
  AdmissionOffer,
  AdmissionOnboardingItem,
  Paginated,
  StudentLifecycleEvent,
} from '~/shared/types'
import type {
  AdmissionGuardianInput,
  AdmissionGuardianUpdate,
  AdmissionOfferInput,
  ApplicationCreate,
  ApplicationDecision,
  ApplicationEnroll,
  ApplicationListQuery,
  ApplicationReview,
  ApplicationUpdate,
  ApplicationWaitlist,
  AssessmentCreate,
  AssessmentUpdate,
  IdCardUpdate,
  OfferResponse,
  OnboardingUpdate,
} from '~/shared/schemas'

type Params = Record<string, string | number | boolean | undefined>

function apiUrl(path: string): string {
  return `${useRuntimeConfig().public.apiBaseUrl}${path}`
}

export const admissionsApi = {
  // --- Applications ------------------------------------------------------
  listApplications: (params?: Partial<ApplicationListQuery>) =>
    api.get<Paginated<AdmissionApplicationListItem>>('/admissions', {
      params: params as Params,
    }),
  getApplication: (id: string) =>
    api.get<AdmissionApplicationDetail>(`/admissions/${id}`),
  createApplication: (body: ApplicationCreate) =>
    api.post<AdmissionApplicationDetail>('/admissions', body),
  updateApplication: (id: string, body: ApplicationUpdate) =>
    api.put<AdmissionApplicationDetail>(`/admissions/${id}`, body),

  // --- Workflow ----------------------------------------------------------
  review: (id: string, body: ApplicationReview = {}) =>
    api.post<AdmissionApplicationDetail>(`/admissions/${id}/review`, body),
  approve: (id: string, body: ApplicationDecision) =>
    api.post<AdmissionApplicationDetail>(`/admissions/${id}/approve`, body),
  reject: (id: string, body: ApplicationDecision) =>
    api.post<AdmissionApplicationDetail>(`/admissions/${id}/reject`, body),
  waitlist: (id: string, body: ApplicationWaitlist = {}) =>
    api.post<AdmissionApplicationDetail>(
      `/admissions/${id}/waitlist`,
      body,
    ),
  withdraw: (id: string, body: ApplicationWaitlist = {}) =>
    api.post<AdmissionApplicationDetail>(
      `/admissions/${id}/withdraw`,
      body,
    ),
  enroll: (id: string, body: ApplicationEnroll) =>
    api.post<AdmissionEnrollResult>(`/admissions/${id}/enroll`, body),

  // --- Guardians (Phase 2) -----------------------------------------------
  listGuardians: (id: string) =>
    api.get<{ guardians: AdmissionGuardian[] }>(
      `/admissions/${id}/guardians`,
    ),
  addGuardian: (id: string, body: AdmissionGuardianInput) =>
    api.post<{ guardians: AdmissionGuardian[] }>(
      `/admissions/${id}/guardians`,
      body,
    ),
  updateGuardian: (
    id: string,
    guardianId: string,
    body: AdmissionGuardianUpdate,
  ) =>
    api.put<{ guardians: AdmissionGuardian[] }>(
      `/admissions/${id}/guardians/${guardianId}`,
      body,
    ),
  deactivateGuardian: (id: string, guardianId: string) =>
    api.del<{ guardians: AdmissionGuardian[] }>(
      `/admissions/${id}/guardians/${guardianId}`,
    ),

  // --- Offer + acceptance (Phase 2) --------------------------------------
  issueOffer: (id: string, body: AdmissionOfferInput) =>
    api.post<AdmissionApplicationDetail>(`/admissions/${id}/offer`, body),
  acceptOffer: (id: string, body: OfferResponse = {}) =>
    api.post<AdmissionApplicationDetail>(
      `/admissions/${id}/offer/accept`,
      body,
    ),
  declineOffer: (id: string, body: OfferResponse = {}) =>
    api.post<AdmissionApplicationDetail>(
      `/admissions/${id}/offer/decline`,
      body,
    ),
  verifyDocument: (
    id: string,
    documentId: string,
    body: { status: 'verified' | 'rejected'; notes?: string | null },
  ) =>
    api.patch<AdmissionApplicationDetail>(
      `/admissions/${id}/documents/${documentId}`,
      body,
    ),

  // --- Onboarding + ID cards (Phase 2) -----------------------------------
  listOnboarding: (studentId: string) =>
    api.get<{ items: AdmissionOnboardingItem[] }>(
      `/students/${studentId}/onboarding`,
    ),
  updateOnboarding: (itemId: string, body: OnboardingUpdate) =>
    api.patch<AdmissionOnboardingItem>(`/onboarding/${itemId}`, body),
  listIdCards: (studentId: string) =>
    api.get<{ cards: AdmissionIdCard[] }>(`/students/${studentId}/id-cards`),
  updateIdCard: (cardId: string, body: IdCardUpdate) =>
    api.patch<AdmissionIdCard>(`/id-cards/${cardId}`, body),
  listLifecycle: (studentId: string) =>
    api.get<{ events: StudentLifecycleEvent[] }>(
      `/students/${studentId}/lifecycle`,
    ),

  // --- Assessments / interviews -----------------------------------------
  addAssessment: (id: string, body: AssessmentCreate) =>
    api.post<AdmissionApplicationDetail>(
      `/admissions/${id}/assessments`,
      body,
    ),
  updateAssessment: (
    id: string,
    assessmentId: string,
    body: AssessmentUpdate,
  ) =>
    api.put<AdmissionApplicationDetail>(
      `/admissions/${id}/assessments/${assessmentId}`,
      body,
    ),
  deleteAssessment: (id: string, assessmentId: string) =>
    api.del<AdmissionApplicationDetail>(
      `/admissions/${id}/assessments/${assessmentId}`,
    ),

  // --- Documents (R2) ----------------------------------------------------
  // FormData parts: `file` (the bytes) and `documentType` (text).
  // ofetch sets the multipart boundary; do not set Content-Type.
  uploadDocument: (id: string, form: FormData) =>
    api.post<AdmissionApplicationDetail>(
      `/admissions/${id}/documents`,
      form,
    ),
  deleteDocument: (id: string, documentId: string) =>
    api.del<AdmissionApplicationDetail>(
      `/admissions/${id}/documents/${documentId}`,
    ),
  // Same-origin GET carrying the session cookie (auth required).
  documentUrl: (id: string, documentId: string) =>
    apiUrl(`/admissions/${id}/documents/${documentId}`),
}
