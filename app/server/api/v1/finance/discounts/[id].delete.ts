/** DELETE /api/v1/finance/discounts/{id} */
import { defineEventHandler, getRouterParam } from 'h3'
import { requirePermission } from '~/server/utils/auth/rbac'
import { parseInput } from '~/server/utils/validation'
import { idParamSchema } from '~/shared/schemas'
import {
  deleteStudentDiscount,
  getFinanceActor,
} from '~/server/services/finance'
import { writeAudit } from '~/server/utils/audit'

export default defineEventHandler(async (event) => {
  const auth = requirePermission(event, 'fees.discounts.manage')
  const { id } = parseInput(idParamSchema, {
    id: getRouterParam(event, 'id'),
  })
  const actor = await getFinanceActor(auth)
  await deleteStudentDiscount(id, actor)
  await writeAudit(event, {
    userId: auth.user.id,
    action: 'student_discount.delete',
    resource: 'student_discount',
    resourceId: id,
    description: 'Deleted a student discount.',
  })
  return { ok: true }
})
