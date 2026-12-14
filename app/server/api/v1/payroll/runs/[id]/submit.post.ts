/** POST /api/v1/payroll/runs/{id}/submit — send for owner approval. */
import { defineEventHandler, getRouterParam, setResponseStatus } from 'h3'
import { requirePermission } from '~/server/utils/auth/rbac'
import { parseInput } from '~/server/utils/validation'
import { idParamSchema } from '~/shared/schemas'
import { submitPayrollRun } from '~/server/services/payroll'
import { writeAudit } from '~/server/utils/audit'

export default defineEventHandler(async (event) => {
  const auth = requirePermission(event, 'payroll.manage')
  const { id } = parseInput(idParamSchema, {
    id: getRouterParam(event, 'id'),
  })
  const run = await submitPayrollRun(id, auth.user.id)
  await writeAudit(event, {
    userId: auth.user.id,
    action: 'payroll_run.submit',
    resource: 'payroll_run',
    resourceId: id,
    description: `Submitted payroll ${run.periodMonth} for approval.`,
  })
  setResponseStatus(event, 202)
  return run
})
