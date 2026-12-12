/** POST /api/v1/fee-structures/{id}/reject — owner rejection (§6.5). */
import { defineEventHandler, getRouterParam, readBody } from 'h3'
import { requirePermission } from '~/server/utils/auth/rbac'
import { parseBody, parseInput } from '~/server/utils/validation'
import {
  feeStructureRejectSchema,
  idParamSchema,
} from '~/shared/schemas'
import {
  getFinanceActor,
  rejectFeeStructure,
} from '~/server/services/finance'
import { writeAudit } from '~/server/utils/audit'

export default defineEventHandler(async (event) => {
  const auth = requirePermission(event, 'fees.approve')
  const { id } = parseInput(idParamSchema, {
    id: getRouterParam(event, 'id'),
  })
  const data = parseBody(feeStructureRejectSchema, await readBody(event))
  const actor = await getFinanceActor(auth)
  const structure = await rejectFeeStructure(id, data, actor)
  await writeAudit(event, {
    userId: auth.user.id,
    action: 'fee_structure.reject',
    resource: 'fee_structure',
    resourceId: structure.id,
    description: `Rejected fee structure "${structure.name}": ${data.reason}`,
  })
  return structure
})
