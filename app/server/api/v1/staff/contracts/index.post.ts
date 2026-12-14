/** POST /api/v1/staff/contracts — draft an employment contract. */
import { defineEventHandler, readBody, setResponseStatus } from 'h3'
import { requirePermission } from '~/server/utils/auth/rbac'
import { parseBody } from '~/server/utils/validation'
import { staffContractCreateSchema } from '~/shared/schemas'
import { resolveActorProfile } from '~/server/utils/auth/actor'
import { createContract } from '~/server/services/hr-contracts'
import { writeAudit } from '~/server/utils/audit'

export default defineEventHandler(async (event) => {
  const auth = requirePermission(event, 'staff.contracts.manage')
  const actor = await resolveActorProfile(event, 'staff.contracts.manage')
  const input = parseBody(staffContractCreateSchema, await readBody(event))
  const contract = await createContract(input, actor)
  await writeAudit(event, {
    userId: auth.user.id,
    action: 'staff.contract.create',
    resource: 'staff_contract',
    resourceId: contract.id,
    description: `Contract ${contract.contractNumber} drafted for ${contract.personName}.`,
  })
  setResponseStatus(event, 201)
  return contract
})
