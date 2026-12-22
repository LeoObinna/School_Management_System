/** DELETE /api/v1/families/:id — archives the family, keeps its members. */
import { defineEventHandler, getRouterParam } from 'h3'
import { requirePermission } from '~/server/utils/auth/rbac'
import { parseInput } from '~/server/utils/validation'
import { idParamSchema } from '~/shared/schemas'
import { archiveFamily } from '~/server/services/families'
import { writeAudit } from '~/server/utils/audit'

export default defineEventHandler(async (event) => {
  const auth = requirePermission(event, 'families.manage')
  const { id } = parseInput(idParamSchema, { id: getRouterParam(event, 'id') })
  const family = await archiveFamily(id)
  await writeAudit(event, {
    userId: auth.user.id,
    action: 'family.archive',
    resource: 'family',
    resourceId: family.id,
    description: `Archived family ${family.familyNumber}.`,
  })
  return { message: 'Family archived. Its pupils and guardians are kept.' }
})
