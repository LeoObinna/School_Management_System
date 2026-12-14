/** POST /api/v1/payroll/salaries */
import { defineEventHandler, readBody, setResponseStatus } from 'h3'
import { requirePermission } from '~/server/utils/auth/rbac'
import { parseBody } from '~/server/utils/validation'
import { staffSalaryCreateSchema } from '~/shared/schemas'
import { createStaffSalary } from '~/server/services/payroll'
import { writeAudit } from '~/server/utils/audit'

export default defineEventHandler(async (event) => {
  const auth = requirePermission(event, 'payroll.manage')
  const data = parseBody(staffSalaryCreateSchema, await readBody(event))
  const salary = await createStaffSalary(data)
  await writeAudit(event, {
    userId: auth.user.id,
    action: 'staff_salary.create',
    resource: 'staff_salary',
    resourceId: salary.id,
    description: `Set a base salary of ${salary.baseSalaryKobo} kobo from ${salary.effectiveFrom}.`,
  })
  setResponseStatus(event, 201)
  return salary
})
