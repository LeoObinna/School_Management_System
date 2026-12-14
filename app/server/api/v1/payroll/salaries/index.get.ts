/** GET /api/v1/payroll/salaries */
import { defineEventHandler, getQuery } from 'h3'
import { requirePermission } from '~/server/utils/auth/rbac'
import { parseQueryData } from '~/server/utils/validation'
import { staffSalaryListQuerySchema } from '~/shared/schemas'
import { listStaffSalaries } from '~/server/services/payroll'

export default defineEventHandler(async (event) => {
  requirePermission(event, 'payroll.view')
  const query = parseQueryData(staffSalaryListQuerySchema, getQuery(event))
  return listStaffSalaries(query)
})
