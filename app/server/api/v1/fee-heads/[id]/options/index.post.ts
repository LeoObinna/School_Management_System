/** POST /api/v1/fee-heads/:id/options — add a priced option (size, route, hours). */
import { defineEventHandler, getRouterParam, readBody, setResponseStatus } from 'h3'
import { requirePermission } from '~/server/utils/auth/rbac'
import { parseBody, parseInput } from '~/server/utils/validation'
import { feeHeadOptionCreateSchema, idParamSchema } from '~/shared/schemas'
import { createFeeHeadOption } from '~/server/services/fee-heads'
import { writeAudit } from '~/server/utils/audit'

export default defineEventHandler(async (event) => {
  const auth = requirePermission(event, 'fees.manage_structure')
  const { id } = parseInput(idParamSchema, { id: getRouterParam(event, 'id') })
  const data = parseBody(feeHeadOptionCreateSchema, await readBody(event))
  const head = await createFeeHeadOption(id, data)
  await writeAudit(event, {
    userId: auth.user.id,
    action: 'fee_head.option.create',
    resource: 'fee_head',
    resourceId: id,
    description: `Added option “${data.label}” to “${head.name}”.`,
  })
  setResponseStatus(event, 201)
  return head
})
