/** PUT /api/v1/payroll/components/{id} */
import { defineEventHandler, getRouterParam, readBody } from 'h3'
import { requirePermission } from '~/server/utils/auth/rbac'
import { parseBody, parseInput } from '~/server/utils/validation'
import { idParamSchema, salaryComponentUpdateSchema } from '~/shared/schemas'
import { updateSalaryComponent } from '~/server/services/payroll'
import { writeAudit } from '~/server/utils/audit'

export default defineEventHandler(async (event) => {
  const auth = requirePermission(event, 'payroll.manage')
  const { id } = parseInput(idParamSchema, {
    id: getRouterParam(event, 'id'),
  })
  const data = parseBody(salaryComponentUpdateSchema, await readBody(event))
  const component = await updateSalaryComponent(id, data)
  await writeAudit(event, {
    userId: auth.user.id,
    action: 'salary_component.update',
    resource: 'salary_component',
    resourceId: id,
    description: `Updated salary component ${component.name}.`,
  })
  return component
})
