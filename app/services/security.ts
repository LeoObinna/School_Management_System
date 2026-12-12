/**
 * Security & safety API access layer.
 * Centralized — components never call $fetch directly.
 */
import { api } from './api'
import type {
  AttendanceGateCrossCheck,
  CampusPresence,
  EmergencyAlertItem,
  EmergencyParentNotificationResult,
  IncidentReportItem,
  Paginated,
  PickupAuthorizationItem,
  PickupQrCredential,
  SecurityOverview,
  StaffGateLogListItem,
  StaffHoursReconciliation,
  StudentGateLogListItem,
  VisitorLogItem,
  VisitorPreRegistrationItem,
} from '~/shared/types'
import type {
  EmergencyCreate,
  EmergencyHeadcountInput,
  EmergencyListQuery,
  IncidentCreate,
  IncidentListQuery,
  IncidentUpdate,
  PickupAuthorizationCreate,
  PickupAuthorizationListQuery,
  PickupAuthorizationReview,
  PickupAuthorizationUpdate,
  PickupQrIssue,
  StaffGateLogCreate,
  StaffGateLogListQuery,
  StudentGateLogCreate,
  StudentGateLogListQuery,
  VisitorCreate,
  VisitorListQuery,
  VisitorPreRegistrationCheckIn,
  VisitorPreRegistrationCreate,
  VisitorPreRegistrationListQuery,
} from '~/shared/schemas'

type Params = Record<string, string | number | boolean | undefined>

export const securityApi = {
  overview: () => api.get<SecurityOverview>('/security/overview'),
  campus: () => api.get<CampusPresence>('/security/campus'),
  attendanceCrossCheck: (date?: string) =>
    api.get<AttendanceGateCrossCheck>('/security/attendance-cross-check', {
      params: date ? { date } : undefined,
    }),

  staffGate: {
    list: (params?: Partial<StaffGateLogListQuery>) =>
      api.get<Paginated<StaffGateLogListItem>>('/security/staff-gate', {
        params: params as Params,
      }),
    create: (body: StaffGateLogCreate) =>
      api.post<StaffGateLogListItem>('/security/staff-gate', body),
  },

  studentGate: {
    list: (params?: Partial<StudentGateLogListQuery>) =>
      api.get<Paginated<StudentGateLogListItem>>('/security/student-gate', {
        params: params as Params,
      }),
    create: (body: StudentGateLogCreate) =>
      api.post<StudentGateLogListItem>('/security/student-gate', body),
  },

  pickup: {
    list: (params?: Partial<PickupAuthorizationListQuery>) =>
      api.get<Paginated<PickupAuthorizationItem>>(
        '/security/pickup-authorizations',
        { params: params as Params },
      ),
    create: (body: PickupAuthorizationCreate) =>
      api.post<PickupAuthorizationItem>(
        '/security/pickup-authorizations',
        body,
      ),
    update: (id: string, body: PickupAuthorizationUpdate) =>
      api.patch<PickupAuthorizationItem>(
        `/security/pickup-authorizations/${id}`,
        body,
      ),
    review: (id: string, body: PickupAuthorizationReview) =>
      api.post<PickupAuthorizationItem>(
        `/security/pickup-authorizations/${id}/review`,
        body,
      ),
    verify: (code: string) =>
      api.post<PickupAuthorizationItem>(
        '/security/pickup-authorizations/verify',
        { code },
      ),
    photoUrl: (id: string) =>
      `/api/v1/security/pickup-authorizations/${id}/photo`,
    uploadPhoto: (id: string, form: FormData) =>
      api.post<PickupAuthorizationItem>(
        `/security/pickup-authorizations/${id}/photo`,
        form,
      ),
    issueQr: (id: string, body?: PickupQrIssue) =>
      api.post<PickupQrCredential>(
        `/security/pickup-authorizations/${id}/qr`,
        body ?? {},
      ),
  },

  visitorPreRegistrations: {
    list: (params?: Partial<VisitorPreRegistrationListQuery>) =>
      api.get<Paginated<VisitorPreRegistrationItem>>(
        '/security/visitors/pre-registrations',
        { params: params as Params },
      ),
    create: (body: VisitorPreRegistrationCreate) =>
      api.post<VisitorPreRegistrationItem>(
        '/security/visitors/pre-registrations',
        body,
      ),
    checkIn: (id: string, body?: VisitorPreRegistrationCheckIn) =>
      api.post<VisitorPreRegistrationItem>(
        `/security/visitors/pre-registrations/${id}/check-in`,
        body ?? {},
      ),
    cancel: (id: string) =>
      api.post<VisitorPreRegistrationItem>(
        `/security/visitors/pre-registrations/${id}/cancel`,
      ),
  },

  staffHours: (params?: { from?: string; to?: string }) =>
    api.get<StaffHoursReconciliation>('/security/staff-hours', {
      params: params as Params,
    }),

  visitors: {
    list: (params?: Partial<VisitorListQuery>) =>
      api.get<Paginated<VisitorLogItem>>('/security/visitors', {
        params: params as Params,
      }),
    create: (body: VisitorCreate) =>
      api.post<VisitorLogItem>('/security/visitors', body),
    checkout: (id: string) =>
      api.post<VisitorLogItem>(`/security/visitors/${id}/checkout`),
  },

  incidents: {
    list: (params?: Partial<IncidentListQuery>) =>
      api.get<Paginated<IncidentReportItem>>('/security/incidents', {
        params: params as Params,
      }),
    create: (body: IncidentCreate) =>
      api.post<IncidentReportItem>('/security/incidents', body),
    update: (id: string, body: IncidentUpdate) =>
      api.patch<IncidentReportItem>(`/security/incidents/${id}`, body),
    uploadPhoto: (id: string, form: FormData) =>
      api.post<IncidentReportItem>(`/security/incidents/${id}/photo`, form),
    photoUrl: (id: string) => `/api/v1/security/incidents/${id}/photo`,
  },

  emergency: {
    list: (params?: Partial<EmergencyListQuery>) =>
      api.get<Paginated<EmergencyAlertItem>>('/security/emergency', {
        params: params as Params,
      }),
    create: (body: EmergencyCreate) =>
      api.post<EmergencyAlertItem>('/security/emergency', body),
    resolve: (id: string) =>
      api.post<EmergencyAlertItem>(`/security/emergency/${id}/resolve`),
    headcount: (id: string, body: EmergencyHeadcountInput) =>
      api.post<EmergencyAlertItem>(
        `/security/emergency/${id}/headcount`,
        body,
      ),
    notifyParents: (id: string, body?: { message?: string | null }) =>
      api.post<EmergencyParentNotificationResult>(
        `/security/emergency/${id}/notify-parents`,
        body ?? {},
      ),
  },
}
