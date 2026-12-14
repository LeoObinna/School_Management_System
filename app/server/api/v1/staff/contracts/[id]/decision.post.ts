/** POST /api/v1/staff/contracts/:id/decision — approve or reject. */
import { defineEventHandler, getRouterParam, readBody } from 'h3'
import { requirePermission } from '~/server/utils/auth/rbac'
import { parseBody } from '~/server/utils/validation'
import { staffContractDecisionSchema } from '~/shared/schemas'
import { resolveActorProfile } from '~/server/utils/auth/actor'
import { decideContract } from '~/server/services/hr-contracts'
import { writeAudit } from '~/server/utils/audit'

export default defineEventHandler(async (event) => {
  const auth = requirePermission(event, 'staff.contracts.approve')
  const id = getRouterParam(event, 'id')!
  const actor = await resolveActorProfile(event, 'staff.contracts.approve')
  const input = parseBody(staffContractDecisionSchema, await readBody(event))
  const contract = await decideContract(id, input, actor)
  await writeAudit(event, {
    userId: auth.user.id,
    action: 'staff.contract.decision',
    resource: 'staff_contract',
    resourceId: contract.id,
    description: `Contract ${contract.contractNumber} ${input.decision}.`,
  })
  return contract
})
