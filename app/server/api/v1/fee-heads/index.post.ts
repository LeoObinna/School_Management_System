/** POST /api/v1/fee-heads — add a row to the unified bill. */
import { defineEventHandler, readBody, setResponseStatus } from 'h3'
import { requirePermission } from '~/server/utils/auth/rbac'
import { parseBody } from '~/server/utils/validation'
import { feeHeadCreateSchema } from '~/shared/schemas'
import { createFeeHead } from '~/server/services/fee-heads'
import { writeAudit } from '~/server/utils/audit'

export default defineEventHandler(async (event) => {
  const auth = requirePermission(event, 'fees.manage_structure')
  const data = parseBody(feeHeadCreateSchema, await readBody(event))
  const head = await createFeeHead(data)
  await writeAudit(event, {
    userId: auth.user.id,
    action: 'fee_head.create',
    resource: 'fee_head',
    resourceId: head.id,
    description: `Added fee head “${head.name}” (${head.section}).`,
  })
  setResponseStatus(event, 201)
  return head
})
