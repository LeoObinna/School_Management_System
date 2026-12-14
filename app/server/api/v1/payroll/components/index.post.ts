/** POST /api/v1/payroll/components */
import { defineEventHandler, readBody, setResponseStatus } from 'h3'
import { requirePermission } from '~/server/utils/auth/rbac'
import { parseBody } from '~/server/utils/validation'
import { salaryComponentCreateSchema } from '~/shared/schemas'
import { createSalaryComponent } from '~/server/services/payroll'
import { writeAudit } from '~/server/utils/audit'

export default defineEventHandler(async (event) => {
  const auth = requirePermission(event, 'payroll.manage')
  const data = parseBody(salaryComponentCreateSchema, await readBody(event))
  const component = await createSalaryComponent(data)
  await writeAudit(event, {
    userId: auth.user.id,
    action: 'salary_component.create',
    resource: 'salary_component',
    resourceId: component.id,
    description: `Created ${component.type} component ${component.name} (${component.amountKobo} kobo).`,
  })
  setResponseStatus(event, 201)
  return component
})
