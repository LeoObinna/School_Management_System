/** POST /api/v1/helpdesk/tickets (Phase 4) */
import { defineEventHandler, readBody, setResponseStatus } from 'h3'
import { requirePermission } from '~/server/utils/auth/rbac'
import { parseBody } from '~/server/utils/validation'
import { helpdeskTicketCreateSchema } from '~/shared/schemas/helpdesk'
import {
  createTicket,
  resolveHelpdeskActor,
} from '~/server/services/helpdesk'
import { writeAudit } from '~/server/utils/audit'

export default defineEventHandler(async (event) => {
  const auth = requirePermission(event, 'helpdesk.create')
  const data = parseBody(helpdeskTicketCreateSchema, await readBody(event))
  const actor = await resolveHelpdeskActor(event, auth)
  const ticket = await createTicket(data, actor)
  await writeAudit(event, {
    userId: auth.user.id,
    action: 'helpdesk.ticket.create',
    resource: 'helpdesk_ticket',
    resourceId: ticket.id,
    description: `Opened ${ticket.kind} ticket "${ticket.subject}".`,
  })
  setResponseStatus(event, 201)
  return ticket
})
