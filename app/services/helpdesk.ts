/**
 * Helpdesk API access layer (Phase 4). Components never call $fetch
 * directly.
 */
import { api } from './api'
import type {
  HelpdeskTicketDetail,
  HelpdeskTicketListItem,
  Paginated,
} from '~/shared/types'
import type {
  HelpdeskMessageCreate,
  HelpdeskTicketCreate,
  HelpdeskTicketListQuery,
  HelpdeskTicketUpdate,
} from '~/shared/schemas/helpdesk'

type Params = Record<string, string | number | boolean | undefined>

export const helpdeskApi = {
  list: (params?: Partial<HelpdeskTicketListQuery>) =>
    api.get<Paginated<HelpdeskTicketListItem>>('/helpdesk/tickets', {
      params: params as Params,
    }),
  get: (id: string) =>
    api.get<HelpdeskTicketDetail>(`/helpdesk/tickets/${id}`),
  create: (body: HelpdeskTicketCreate) =>
    api.post<HelpdeskTicketDetail>('/helpdesk/tickets', body),
  addMessage: (id: string, body: HelpdeskMessageCreate) =>
    api.post<HelpdeskTicketDetail>(`/helpdesk/tickets/${id}/messages`, body),
  update: (id: string, body: HelpdeskTicketUpdate) =>
    api.patch<HelpdeskTicketDetail>(`/helpdesk/tickets/${id}`, body),
}
