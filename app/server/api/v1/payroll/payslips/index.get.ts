/** GET /api/v1/payroll/payslips */
import { defineEventHandler, getQuery } from 'h3'
import { requirePermission } from '~/server/utils/auth/rbac'
import { parseQueryData } from '~/server/utils/validation'
import { payslipListQuerySchema } from '~/shared/schemas'
import { listPayslips } from '~/server/services/payroll'

export default defineEventHandler(async (event) => {
  requirePermission(event, 'payroll.view')
  const query = parseQueryData(payslipListQuerySchema, getQuery(event))
  return listPayslips(query)
})
