/** GET /api/v1/helpdesk/tickets/:id (Phase 4) */
import { defineEventHandler, getRouterParam } from 'h3'
import { requirePermission } from '~/server/utils/auth/rbac'
import { parseInput } from '~/server/utils/validation'
import { idParamSchema } from '~/shared/schemas'
import {
  getTicket,
  resolveHelpdeskActor,
} from '~/server/services/helpdesk'

export default defineEventHandler(async (event) => {
  const auth = requirePermission(event, 'helpdesk.view')
  const { id } = parseInput(idParamSchema, { id: getRouterParam(event, 'id') })
  const actor = await resolveHelpdeskActor(event, auth)
  return getTicket(id, actor)
})
