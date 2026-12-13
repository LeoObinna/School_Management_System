/** PATCH /api/v1/helpdesk/tickets/:id (Phase 4, manager triage) */
import { defineEventHandler, getRouterParam, readBody } from 'h3'
import { requirePermission } from '~/server/utils/auth/rbac'
import { parseBody, parseInput } from '~/server/utils/validation'
import { idParamSchema } from '~/shared/schemas'
import { helpdeskTicketUpdateSchema } from '~/shared/schemas/helpdesk'
import {
  resolveHelpdeskActor,
  updateTicket,
} from '~/server/services/helpdesk'
import { writeAudit } from '~/server/utils/audit'

export default defineEventHandler(async (event) => {
  const auth = requirePermission(event, 'helpdesk.manage')
  const { id } = parseInput(idParamSchema, { id: getRouterParam(event, 'id') })
  const data = parseBody(helpdeskTicketUpdateSchema, await readBody(event))
  const actor = await resolveHelpdeskActor(event, auth)
  const ticket = await updateTicket(id, data, actor)
  await writeAudit(event, {
    userId: auth.user.id,
    action: 'helpdesk.ticket.update',
    resource: 'helpdesk_ticket',
    resourceId: id,
    description: `Triage update on ticket "${ticket.subject}".`,
    metadata: { ...data },
  })
  return ticket
})
