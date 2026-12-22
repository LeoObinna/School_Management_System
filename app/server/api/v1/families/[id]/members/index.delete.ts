/** DELETE /api/v1/families/:id/members?kind=student|parent&memberId= */
import { defineEventHandler, getQuery, getRouterParam } from 'h3'
import { requirePermission } from '~/server/utils/auth/rbac'
import { parseInput } from '~/server/utils/validation'
import { familyMemberRemoveQuerySchema, idParamSchema } from '~/shared/schemas'
import { removeFamilyMember } from '~/server/services/families'
import { writeAudit } from '~/server/utils/audit'

export default defineEventHandler(async (event) => {
  const auth = requirePermission(event, 'families.manage')
  const { id } = parseInput(idParamSchema, { id: getRouterParam(event, 'id') })
  const query = parseInput(familyMemberRemoveQuerySchema, getQuery(event))
  const family = await removeFamilyMember(id, query.kind, query.memberId)
  await writeAudit(event, {
    userId: auth.user.id,
    action: 'family.member.remove',
    resource: 'family',
    resourceId: id,
    description: `Removed ${query.kind} ${query.memberId} from family ${family.familyNumber}.`,
  })
  return family
})
