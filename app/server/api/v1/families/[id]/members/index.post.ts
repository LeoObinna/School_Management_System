/** POST /api/v1/families/:id/members — add a pupil or guardian. */
import { defineEventHandler, getRouterParam, readBody } from 'h3'
import { requirePermission } from '~/server/utils/auth/rbac'
import { parseBody, parseInput } from '~/server/utils/validation'
import { familyMemberBodySchema, idParamSchema } from '~/shared/schemas'
import { addFamilyMember } from '~/server/services/families'
import { writeAudit } from '~/server/utils/audit'

export default defineEventHandler(async (event) => {
  const auth = requirePermission(event, 'families.manage')
  const { id } = parseInput(idParamSchema, { id: getRouterParam(event, 'id') })
  const data = parseBody(familyMemberBodySchema, await readBody(event))
  const result = await addFamilyMember(id, data)
  await writeAudit(event, {
    userId: auth.user.id,
    action: 'family.member.add',
    resource: 'family',
    resourceId: id,
    description: `Added ${data.kind} ${data.id} to family ${result.family.familyNumber} (${result.added.students} pupil(s), ${result.added.parents} guardian(s)).`,
  })
  return result
})
