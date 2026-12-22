/** PUT /api/v1/fee-heads/:id — rename, move, retire or change a row's rules. */
import { defineEventHandler, getRouterParam, readBody } from 'h3'
import { requirePermission } from '~/server/utils/auth/rbac'
import { parseBody, parseInput } from '~/server/utils/validation'
import { feeHeadUpdateSchema, idParamSchema } from '~/shared/schemas'
import { updateFeeHead } from '~/server/services/fee-heads'
import { writeAudit } from '~/server/utils/audit'

export default defineEventHandler(async (event) => {
  const auth = requirePermission(event, 'fees.manage_structure')
  const { id } = parseInput(idParamSchema, { id: getRouterParam(event, 'id') })
  const data = parseBody(feeHeadUpdateSchema, await readBody(event))
  const head = await updateFeeHead(id, data)
  await writeAudit(event, {
    userId: auth.user.id,
    action: 'fee_head.update',
    resource: 'fee_head',
    resourceId: id,
    description: `Updated fee head “${head.name}” (${Object.keys(data).join(', ')}).`,
  })
  return head
})
