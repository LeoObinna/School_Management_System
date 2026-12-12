/** POST /api/v1/finance/discounts — award a scholarship/discount. */
import { defineEventHandler, readBody, setResponseStatus } from 'h3'
import { requirePermission } from '~/server/utils/auth/rbac'
import { parseBody } from '~/server/utils/validation'
import { studentDiscountCreateSchema } from '~/shared/schemas'
import {
  createStudentDiscount,
  getFinanceActor,
} from '~/server/services/finance'
import { writeAudit } from '~/server/utils/audit'

export default defineEventHandler(async (event) => {
  const auth = requirePermission(event, 'fees.discounts.manage')
  const data = parseBody(studentDiscountCreateSchema, await readBody(event))
  const actor = await getFinanceActor(auth)
  const discount = await createStudentDiscount(data, actor)
  await writeAudit(event, {
    userId: auth.user.id,
    action: 'student_discount.create',
    resource: 'student_discount',
    resourceId: discount.id,
    description: `Awarded ${discount.type} "${discount.name}" to student ${discount.studentId}.`,
  })
  setResponseStatus(event, 201)
  return discount
})
