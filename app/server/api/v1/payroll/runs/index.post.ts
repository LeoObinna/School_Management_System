/** POST /api/v1/payroll/runs — prepare the monthly run. */
import { defineEventHandler, readBody, setResponseStatus } from 'h3'
import { requirePermission } from '~/server/utils/auth/rbac'
import { parseBody } from '~/server/utils/validation'
import { payrollRunCreateSchema } from '~/shared/schemas'
import { createPayrollRun } from '~/server/services/payroll'
import { writeAudit } from '~/server/utils/audit'

export default defineEventHandler(async (event) => {
  const auth = requirePermission(event, 'payroll.manage')
  const data = parseBody(payrollRunCreateSchema, await readBody(event))
  const run = await createPayrollRun(data, auth.user.id)
  await writeAudit(event, {
    userId: auth.user.id,
    action: 'payroll_run.create',
    resource: 'payroll_run',
    resourceId: run.id,
    description: `Prepared payroll for ${run.periodMonth} (net ${run.netKobo} kobo).`,
  })
  setResponseStatus(event, 201)
  return run
})
