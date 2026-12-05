/**
 * PATCH /api/v1/me/profile — update the caller's own display name/phone.
 * Identity (email, roles, activation) is intentionally not editable here.
 */
import { defineEventHandler, readBody } from 'h3'
import { requireUser } from '~/server/utils/auth/rbac'
import { parseInput } from '~/server/utils/validation'
import { updateProfileSchema } from '~/shared/schemas'
import { updateOwnProfile } from '~/server/services/users'
import { writeAudit } from '~/server/utils/audit'
import { smsFieldError } from '~/server/utils/http-errors'

const selfProfileSchema = updateProfileSchema.pick({ name: true, phone: true })

export default defineEventHandler(async (event) => {
  const auth = requireUser(event)
  const data = parseInput(selfProfileSchema, await readBody(event))
  if (data.name === undefined && data.phone === undefined) {
    throw smsFieldError('_', 'Provide a name or phone number to update.')
  }
  const user = await updateOwnProfile(auth.user.id, {
    ...(data.name !== undefined ? { name: data.name } : {}),
    ...(data.phone !== undefined ? { phone: data.phone } : {}),
  })
  await writeAudit(event, {
    userId: auth.user.id,
    action: 'me.profile.updated',
    resource: 'user',
    resourceId: auth.user.id,
    description: 'Updated own profile details.',
  })
  return { user }
})
