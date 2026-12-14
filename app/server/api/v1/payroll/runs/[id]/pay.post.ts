/** POST /api/v1/payroll/runs/{id}/pay — pay an approved run. */
import { defineEventHandler, getRouterParam, readBody } from 'h3'
import { requirePermission } from '~/server/utils/auth/rbac'
import { parseBody, parseInput } from '~/server/utils/validation'
import { idParamSchema, payrollPaySchema } from '~/shared/schemas'
import { payPayrollRun } from '~/server/services/payroll'
import { writeAudit } from '~/server/utils/audit'

export default defineEventHandler(async (event) => {
  const auth = requirePermission(event, 'payroll.manage')
  const { id } = parseInput(idParamSchema, {
    id: getRouterParam(event, 'id'),
  })
  const data = parseBody(payrollPaySchema, await readBody(event))
  const run = await payPayrollRun(id, data, auth.user.id)
  await writeAudit(event, {
    userId: auth.user.id,
    action: 'payroll_run.pay',
    resource: 'payroll_run',
    resourceId: id,
    description: `Paid payroll ${run.periodMonth} by ${run.paymentMethod}.`,
  })
  return run
})
