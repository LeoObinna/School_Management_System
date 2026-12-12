/** GET /api/v1/finance/discounts — list scholarships & discounts. */
import { defineEventHandler, getQuery } from 'h3'
import { requireAnyPermission } from '~/server/utils/auth/rbac'
import { parseQueryData } from '~/server/utils/validation'
import { studentDiscountListQuerySchema } from '~/shared/schemas'
import {
  getFinanceActor,
  listStudentDiscounts,
} from '~/server/services/finance'

export default defineEventHandler(async (event) => {
  const auth = requireAnyPermission(event, [
    'fees.discounts.manage',
    'fees.view',
    'invoices.view',
  ])
  const query = parseQueryData(studentDiscountListQuerySchema, getQuery(event))
  const actor = await getFinanceActor(auth)
  return listStudentDiscounts(query, actor)
})
