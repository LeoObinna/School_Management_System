/** PUT /api/v1/students/:id/fee-selections — choose a size or sign up for a service. */
import { defineEventHandler, getRouterParam, readBody } from 'h3'
import { requirePermission } from '~/server/utils/auth/rbac'
import { parseBody, parseInput } from '~/server/utils/validation'
import { idParamSchema, studentFeeSelectionSchema } from '~/shared/schemas'
import { saveStudentFeeSelection } from '~/server/services/fee-heads'
import { writeAudit } from '~/server/utils/audit'

export default defineEventHandler(async (event) => {
  const auth = requirePermission(event, 'fees.selections.manage')
  const { id } = parseInput(idParamSchema, { id: getRouterParam(event, 'id') })
  const data = parseBody(studentFeeSelectionSchema, await readBody(event))
  const list = await saveStudentFeeSelection(id, data, auth.user.id)
  const saved = list.find((s) => s.feeHeadId === data.feeHeadId)
  await writeAudit(event, {
    userId: auth.user.id,
    action: 'student.fee_selection.save',
    resource: 'student',
    resourceId: id,
    description: `Set ${saved?.feeHeadName ?? 'a fee head'} to “${saved?.optionLabel ?? ''}” × ${saved?.quantity ?? 1}.`,
  })
  return { data: list }
})
