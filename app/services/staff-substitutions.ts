/** Staff substitution client API (Student safety & operations). */
import { api } from './api'
import type {
  SubstitutionCreate,
  SubstitutionListQuery,
  SubstitutionUpdate,
} from '~/shared/schemas'
import type { Paginated, StaffSubstitutionItem } from '~/shared/types'

type Params = Record<string, string | number | boolean | undefined>

export const staffSubstitutionsApi = {
  list: (params?: Partial<SubstitutionListQuery>) =>
    api.get<Paginated<StaffSubstitutionItem>>('/staff/substitutions', {
      params: params as Params,
    }),
  create: (body: SubstitutionCreate) =>
    api.post<StaffSubstitutionItem>('/staff/substitutions', body),
  update: (id: string, body: SubstitutionUpdate) =>
    api.patch<StaffSubstitutionItem>(`/staff/substitutions/${id}`, body),
}
