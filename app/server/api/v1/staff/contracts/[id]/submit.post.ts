/** POST /api/v1/staff/contracts/:id/submit — send a contract for approval. */
import { defineEventHandler, getRouterParam } from 'h3'
import { requirePermission } from '~/server/utils/auth/rbac'
import { resolveActorProfile } from '~/server/utils/auth/actor'
import { submitContract } from '~/server/services/hr-contracts'
import { writeAudit } from '~/server/utils/audit'

export default defineEventHandler(async (event) => {
  const auth = requirePermission(event, 'staff.contracts.manage')
  const id = getRouterParam(event, 'id')!
  const actor = await resolveActorProfile(event, 'staff.contracts.manage')
  const contract = await submitContract(id, actor)
  await writeAudit(event, {
    userId: auth.user.id,
    action: 'staff.contract.submit',
    resource: 'staff_contract',
    resourceId: contract.id,
    description: `Contract ${contract.contractNumber} submitted for approval.`,
  })
  return contract
})
