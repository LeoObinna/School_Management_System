/** GET /api/v1/payroll/components */
import { defineEventHandler } from 'h3'
import { requirePermission } from '~/server/utils/auth/rbac'
import { listSalaryComponents } from '~/server/services/payroll'

export default defineEventHandler(async (event) => {
  requirePermission(event, 'payroll.view')
  return listSalaryComponents()
})
