/** PATCH /api/v1/staff/substitutions/:id — confirm, complete or cancel. */
import { defineEventHandler, getRouterParam, readBody } from 'h3'
import { requirePermission } from '~/server/utils/auth/rbac'
import { parseBody } from '~/server/utils/validation'
import { substitutionUpdateSchema } from '~/shared/schemas'
import { updateSubstitution } from '~/server/services/staff-substitutions'
import { writeAudit } from '~/server/utils/audit'

export default defineEventHandler(async (event) => {
  const auth = requirePermission(event, 'staff.substitutes.manage')
  const id = getRouterParam(event, 'id')!
  const input = parseBody(substitutionUpdateSchema, await readBody(event))
  const substitution = await updateSubstitution(id, input)
  await writeAudit(event, {
    userId: auth.user.id,
    action: 'staff.substitution.update',
    resource: 'staff_substitution',
    resourceId: substitution.id,
    description: `Substitution for ${substitution.absentPersonName} marked ${substitution.status}.`,
  })
  return substitution
})
