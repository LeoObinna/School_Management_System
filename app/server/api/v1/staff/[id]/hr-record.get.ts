/** GET /api/v1/staff/:id/hr-record */
import { defineEventHandler, getRouterParam } from 'h3'
import { requirePermission } from '~/server/utils/auth/rbac'
import { parseInput } from '~/server/utils/validation'
import { idParamSchema } from '~/shared/schemas'
import { getStaffHrRecord } from '~/server/services/people-records'

export default defineEventHandler(async (event) => {
  requirePermission(event, 'staff.hr_records.view')
  const { id } = parseInput(idParamSchema, { id: getRouterParam(event, 'id') })
  return getStaffHrRecord(id)
})
