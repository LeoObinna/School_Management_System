/** PATCH /api/v1/onboarding/:id — complete or waive a checklist item */
import { defineEventHandler, getRouterParam, readBody } from 'h3'
import { requirePermission } from '~/server/utils/auth/rbac'
import { parseBody, parseInput } from '~/server/utils/validation'
import { idParamSchema, onboardingUpdateSchema } from '~/shared/schemas'
import { updateOnboardingItem } from '~/server/services/enrolment'
import { writeAudit } from '~/server/utils/audit'

export default defineEventHandler(async (event) => {
  const auth = requirePermission(event, 'admissions.onboarding.manage')
  const { id } = parseInput(idParamSchema, { id: getRouterParam(event, 'id') })
  const data = parseBody(onboardingUpdateSchema, await readBody(event))
  const item = await updateOnboardingItem(id, data, { userId: auth.user.id })
  await writeAudit(event, {
    userId: auth.user.id,
    action: 'student.onboarding.update',
    resource: 'student_onboarding_item',
    resourceId: id,
    description: `Marked onboarding item "${item.label}" as ${item.status}.`,
    metadata: { studentId: item.studentId },
  })
  return item
})
