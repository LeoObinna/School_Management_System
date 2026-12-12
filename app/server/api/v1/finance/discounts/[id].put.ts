/** PUT /api/v1/finance/discounts/{id} */
import { defineEventHandler, getRouterParam, readBody } from 'h3'
import { requirePermission } from '~/server/utils/auth/rbac'
import { parseBody, parseInput } from '~/server/utils/validation'
import { idParamSchema, studentDiscountUpdateSchema } from '~/shared/schemas'
import {
  getFinanceActor,
  updateStudentDiscount,
} from '~/server/services/finance'
import { writeAudit } from '~/server/utils/audit'

export default defineEventHandler(async (event) => {
  const auth = requirePermission(event, 'fees.discounts.manage')
  const { id } = parseInput(idParamSchema, {
    id: getRouterParam(event, 'id'),
  })
  const data = parseBody(studentDiscountUpdateSchema, await readBody(event))
  const actor = await getFinanceActor(auth)
  const discount = await updateStudentDiscount(id, data, actor)
  await writeAudit(event, {
    userId: auth.user.id,
    action: 'student_discount.update',
    resource: 'student_discount',
    resourceId: id,
    description: `Updated discount "${discount.name}".`,
  })
  return discount
})
