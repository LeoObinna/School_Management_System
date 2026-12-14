/** PATCH /api/v1/staff/contracts/:id — edit a draft or rejected contract. */
import { defineEventHandler, getRouterParam, readBody } from 'h3'
import { requirePermission } from '~/server/utils/auth/rbac'
import { parseBody } from '~/server/utils/validation'
import { staffContractUpdateSchema } from '~/shared/schemas'
import { resolveActorProfile } from '~/server/utils/auth/actor'
import { updateContract } from '~/server/services/hr-contracts'
import { writeAudit } from '~/server/utils/audit'

export default defineEventHandler(async (event) => {
  const auth = requirePermission(event, 'staff.contracts.manage')
  const id = getRouterParam(event, 'id')!
  const actor = await resolveActorProfile(event, 'staff.contracts.manage')
  const input = parseBody(staffContractUpdateSchema, await readBody(event))
  const contract = await updateContract(id, input, actor)
  await writeAudit(event, {
    userId: auth.user.id,
    action: 'staff.contract.update',
    resource: 'staff_contract',
    resourceId: contract.id,
    description: `Contract ${contract.contractNumber} updated.`,
  })
  return contract
})
