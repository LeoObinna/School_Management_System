/** PUT /api/v1/families/:id */
import { defineEventHandler, getRouterParam, readBody } from 'h3'
import { requirePermission } from '~/server/utils/auth/rbac'
import { parseBody, parseInput } from '~/server/utils/validation'
import { familyUpdateSchema, idParamSchema } from '~/shared/schemas'
import { updateFamily } from '~/server/services/families'
import { writeAudit } from '~/server/utils/audit'

export default defineEventHandler(async (event) => {
  const auth = requirePermission(event, 'families.manage')
  const { id } = parseInput(idParamSchema, { id: getRouterParam(event, 'id') })
  const data = parseBody(familyUpdateSchema, await readBody(event))
  const family = await updateFamily(id, data)
  await writeAudit(event, {
    userId: auth.user.id,
    action: 'family.update',
    resource: 'family',
    resourceId: family.id,
    description: `Updated family ${family.familyNumber}.`,
  })
  return family
})
