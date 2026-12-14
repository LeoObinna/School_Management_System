/** GET /api/v1/payroll/runs */
import { defineEventHandler, getQuery } from 'h3'
import { requirePermission } from '~/server/utils/auth/rbac'
import { parseQueryData } from '~/server/utils/validation'
import { payrollRunListQuerySchema } from '~/shared/schemas'
import { listPayrollRuns } from '~/server/services/payroll'

export default defineEventHandler(async (event) => {
  requirePermission(event, 'payroll.view')
  const query = parseQueryData(payrollRunListQuerySchema, getQuery(event))
  return listPayrollRuns(query)
})
