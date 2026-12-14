/** POST /api/v1/staff/contracts/:id/terminate */
import { defineEventHandler, getRouterParam, readBody } from 'h3'
import { requirePermission } from '~/server/utils/auth/rbac'
import { parseBody } from '~/server/utils/validation'
import { staffContractTerminateSchema } from '~/shared/schemas'
import { resolveActorProfile } from '~/server/utils/auth/actor'
import { terminateContract } from '~/server/services/hr-contracts'
import { writeAudit } from '~/server/utils/audit'

export default defineEventHandler(async (event) => {
  const auth = requirePermission(event, 'staff.contracts.manage')
  const id = getRouterParam(event, 'id')!
  const actor = await resolveActorProfile(event, 'staff.contracts.manage')
  const input = parseBody(staffContractTerminateSchema, await readBody(event))
  const contract = await terminateContract(id, input, actor)
  await writeAudit(event, {
    userId: auth.user.id,
    action: 'staff.contract.terminate',
    resource: 'staff_contract',
    resourceId: contract.id,
    description: `Contract ${contract.contractNumber} terminated: ${input.reason}.`,
  })
  return contract
})
