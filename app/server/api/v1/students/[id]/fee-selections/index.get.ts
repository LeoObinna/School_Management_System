/** GET /api/v1/students/:id/fee-selections — the pupil's sizes and services. */
import { defineEventHandler, getRouterParam } from 'h3'
import { requirePermission } from '~/server/utils/auth/rbac'
import { parseInput } from '~/server/utils/validation'
import { idParamSchema } from '~/shared/schemas'
import { listStudentFeeSelections } from '~/server/services/fee-heads'

export default defineEventHandler(async (event) => {
  requirePermission(event, 'fees.selections.manage')
  const { id } = parseInput(idParamSchema, { id: getRouterParam(event, 'id') })
  return { data: await listStudentFeeSelections(id) }
})
