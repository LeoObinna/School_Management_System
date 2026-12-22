/**
 * Families, pupil health / emergency contacts and staff HR records
 * (Phase 2). Typed wrappers for the Nitro routes.
 */
import { api } from './api'
import type {
  EmergencyContactCreate,
  EmergencyContactUpdate,
  FamilyCreate,
  FamilyMemberBody,
  FamilyUpdate,
  StaffHrRecordUpdate,
  StudentHealthUpdate,
} from '~/shared/schemas'
import type {
  Family,
  FamilyDetail,
  FamilyListItem,
  Paginated,
  StaffHrRecord,
  StudentEmergencyContact,
  StudentHealthProfile,
} from '~/shared/types'

type Params = Record<string, string | number | boolean | undefined>

export const familiesApi = {
  list: (params?: Params) =>
    api.get<Paginated<FamilyListItem>>('/families', { params }),
  get: (id: string) => api.get<FamilyDetail>(`/families/${id}`),
  create: (body: FamilyCreate) => api.post<Family>('/families', body),
  update: (id: string, body: FamilyUpdate) =>
    api.put<Family>(`/families/${id}`, body),
  archive: (id: string) => api.del<{ message: string }>(`/families/${id}`),
  addMember: (id: string, body: FamilyMemberBody) =>
    api.post<{ family: FamilyDetail; added: { students: number; parents: number } }>(
      `/families/${id}/members`,
      body,
    ),
  removeMember: (id: string, kind: 'student' | 'parent', memberId: string) =>
    api.del<FamilyDetail>(`/families/${id}/members`, {
      params: { kind, memberId },
    }),
}

export const peopleRecordsApi = {
  getHealth: (studentId: string) =>
    api.get<StudentHealthProfile>(`/students/${studentId}/health`),
  saveHealth: (studentId: string, body: StudentHealthUpdate) =>
    api.put<StudentHealthProfile>(`/students/${studentId}/health`, body),
  listEmergencyContacts: (studentId: string) =>
    api.get<StudentEmergencyContact[]>(`/students/${studentId}/emergency-contacts`),
  createEmergencyContact: (studentId: string, body: EmergencyContactCreate) =>
    api.post<StudentEmergencyContact>(`/students/${studentId}/emergency-contacts`, body),
  updateEmergencyContact: (
    studentId: string,
    contactId: string,
    body: EmergencyContactUpdate,
  ) =>
    api.put<StudentEmergencyContact>(
      `/students/${studentId}/emergency-contacts/${contactId}`,
      body,
    ),
  deleteEmergencyContact: (studentId: string, contactId: string) =>
    api.del<{ message: string }>(`/students/${studentId}/emergency-contacts/${contactId}`),
  getStaffHrRecord: (staffId: string) =>
    api.get<StaffHrRecord>(`/staff/${staffId}/hr-record`),
  saveStaffHrRecord: (staffId: string, body: StaffHrRecordUpdate) =>
    api.put<StaffHrRecord>(`/staff/${staffId}/hr-record`, body),
}
