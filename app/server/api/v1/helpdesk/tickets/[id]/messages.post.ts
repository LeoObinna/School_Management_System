/** POST /api/v1/helpdesk/tickets/:id/messages (Phase 4) */
import { defineEventHandler, getRouterParam, readBody, setResponseStatus } from 'h3'
import { requirePermission } from '~/server/utils/auth/rbac'
import { parseBody, parseInput } from '~/server/utils/validation'
import { idParamSchema } from '~/shared/schemas'
import { helpdeskMessageCreateSchema } from '~/shared/schemas/helpdesk'
import {
  addMessage,
  resolveHelpdeskActor,
} from '~/server/services/helpdesk'

export default defineEventHandler(async (event) => {
  const auth = requirePermission(event, 'helpdesk.view')
  const { id } = parseInput(idParamSchema, { id: getRouterParam(event, 'id') })
  const data = parseBody(helpdeskMessageCreateSchema, await readBody(event))
  const actor = await resolveHelpdeskActor(event, auth)
  const ticket = await addMessage(id, data, actor)
  setResponseStatus(event, 201)
  return ticket
})
