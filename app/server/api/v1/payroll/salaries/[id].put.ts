/** PUT /api/v1/payroll/salaries/{id} */
import { defineEventHandler, getRouterParam, readBody } from 'h3'
import { requirePermission } from '~/server/utils/auth/rbac'
import { parseBody, parseInput } from '~/server/utils/validation'
import { idParamSchema, staffSalaryUpdateSchema } from '~/shared/schemas'
import { updateStaffSalary } from '~/server/services/payroll'
import { writeAudit } from '~/server/utils/audit'

export default defineEventHandler(async (event) => {
  const auth = requirePermission(event, 'payroll.manage')
  const { id } = parseInput(idParamSchema, {
    id: getRouterParam(event, 'id'),
  })
  const data = parseBody(staffSalaryUpdateSchema, await readBody(event))
  const salary = await updateStaffSalary(id, data)
  await writeAudit(event, {
    userId: auth.user.id,
    action: 'staff_salary.update',
    resource: 'staff_salary',
    resourceId: id,
    description: `Updated a salary record for ${salary.staffNumber}.`,
  })
  return salary
})
