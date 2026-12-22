/** DELETE /api/v1/students/:id/fee-selections/:headId — stop a service or clear a size. */
import { defineEventHandler, getRouterParam } from 'h3'
import { z } from 'zod'
import { requirePermission } from '~/server/utils/auth/rbac'
import { parseInput } from '~/server/utils/validation'
import { uuidSchema } from '~/shared/schemas'
import { removeStudentFeeSelection } from '~/server/services/fee-heads'
import { writeAudit } from '~/server/utils/audit'

const params = z.object({ id: uuidSchema, headId: uuidSchema })

export default defineEventHandler(async (event) => {
  const auth = requirePermission(event, 'fees.selections.manage')
  const { id, headId } = parseInput(params, {
    id: getRouterParam(event, 'id'),
    headId: getRouterParam(event, 'headId'),
  })
  const list = await removeStudentFeeSelection(id, headId)
  await writeAudit(event, {
    userId: auth.user.id,
    action: 'student.fee_selection.remove',
    resource: 'student',
    resourceId: id,
    description: `Removed a size or service (fee head ${headId}).`,
  })
  return { data: list }
})
