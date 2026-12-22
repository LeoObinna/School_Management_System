/** PUT /api/v1/fee-heads/:id/options/:optionId — reprice, rename or retire an option. */
import { defineEventHandler, getRouterParam, readBody } from 'h3'
import { z } from 'zod'
import { requirePermission } from '~/server/utils/auth/rbac'
import { parseBody, parseInput } from '~/server/utils/validation'
import { feeHeadOptionUpdateSchema, uuidSchema } from '~/shared/schemas'
import { updateFeeHeadOption } from '~/server/services/fee-heads'
import { writeAudit } from '~/server/utils/audit'

const params = z.object({ id: uuidSchema, optionId: uuidSchema })

export default defineEventHandler(async (event) => {
  const auth = requirePermission(event, 'fees.manage_structure')
  const { id, optionId } = parseInput(params, {
    id: getRouterParam(event, 'id'),
    optionId: getRouterParam(event, 'optionId'),
  })
  const data = parseBody(feeHeadOptionUpdateSchema, await readBody(event))
  const head = await updateFeeHeadOption(id, optionId, data)
  await writeAudit(event, {
    userId: auth.user.id,
    action: 'fee_head.option.update',
    resource: 'fee_head',
    resourceId: id,
    description: `Updated an option of “${head.name}” (${Object.keys(data).join(', ')}).`,
  })
  return head
})
