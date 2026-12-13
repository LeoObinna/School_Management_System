/** GET /api/v1/helpdesk/tickets (Phase 4) */
import { defineEventHandler, getQuery } from 'h3'
import { requirePermission } from '~/server/utils/auth/rbac'
import { parseQueryData } from '~/server/utils/validation'
import { helpdeskTicketListQuerySchema } from '~/shared/schemas/helpdesk'
import {
  listTickets,
  resolveHelpdeskActor,
} from '~/server/services/helpdesk'

export default defineEventHandler(async (event) => {
  const auth = requirePermission(event, 'helpdesk.view')
  const query = parseQueryData(helpdeskTicketListQuerySchema, getQuery(event))
  const actor = await resolveHelpdeskActor(event, auth)
  return listTickets(query, actor)
})
