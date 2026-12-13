/** GET /api/v1/messages/:id/audit (Phase 4, audited admin read) */
import { defineEventHandler, getRouterParam } from 'h3'
import { requirePermission } from '~/server/utils/auth/rbac'
import { parseInput } from '~/server/utils/validation'
import { idParamSchema } from '~/shared/schemas'
import { getMessageForAdmin } from '~/server/services/communication'
import { writeAudit } from '~/server/utils/audit'
import { smsForbidden } from '~/server/utils/http-errors'

export default defineEventHandler(async (event) => {
  const auth = requirePermission(event, 'messages.view')
  if (!auth.roles.includes('super_admin') && !auth.roles.includes('admin')) {
    throw smsForbidden('Only an administrator may read another user’s messages.')
  }
  const { id } = parseInput(idParamSchema, { id: getRouterParam(event, 'id') })
  const message = await getMessageForAdmin(id)
  await writeAudit(event, {
    userId: auth.user.id,
    action: 'message.admin_read',
    resource: 'message',
    resourceId: id,
    description: 'Administrator read a message thread.',
    sensitivity: 'restricted',
  })
  return message
})
