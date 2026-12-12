/** POST /api/v1/fee-structures/{id}/approve — owner sign-off (§6.5). */
import { defineEventHandler, getRouterParam } from 'h3'
import { requirePermission } from '~/server/utils/auth/rbac'
import { parseInput } from '~/server/utils/validation'
import { idParamSchema } from '~/shared/schemas'
import {
  approveFeeStructure,
  getFinanceActor,
} from '~/server/services/finance'
import { writeAudit } from '~/server/utils/audit'

export default defineEventHandler(async (event) => {
  const auth = requirePermission(event, 'fees.approve')
  const { id } = parseInput(idParamSchema, {
    id: getRouterParam(event, 'id'),
  })
  const actor = await getFinanceActor(auth)
  const structure = await approveFeeStructure(id, actor)
  await writeAudit(event, {
    userId: auth.user.id,
    action: 'fee_structure.approve',
    resource: 'fee_structure',
    resourceId: structure.id,
    description: `Approved fee structure "${structure.name}".`,
  })
  return structure
})
