/** POST /api/v1/staff/substitutions — assign a substitute teacher. */
import { defineEventHandler, readBody, setResponseStatus } from 'h3'
import { requirePermission } from '~/server/utils/auth/rbac'
import { parseBody } from '~/server/utils/validation'
import { substitutionCreateSchema } from '~/shared/schemas'
import { resolveActorProfile } from '~/server/utils/auth/actor'
import { createSubstitution } from '~/server/services/staff-substitutions'
import { writeAudit } from '~/server/utils/audit'

export default defineEventHandler(async (event) => {
  const auth = requirePermission(event, 'staff.substitutes.manage')
  const actor = await resolveActorProfile(event, 'staff.substitutes.manage')
  const input = parseBody(substitutionCreateSchema, await readBody(event))
  const substitution = await createSubstitution(input, actor)
  await writeAudit(event, {
    userId: auth.user.id,
    action: 'staff.substitution.create',
    resource: 'staff_substitution',
    resourceId: substitution.id,
    description: `${substitution.substituteName} covers ${substitution.absentPersonName} on ${substitution.date}.`,
  })
  setResponseStatus(event, 201)
  return substitution
})
