/**
 * POST /api/v1/auth/mfa/confirm
 *
 * Confirms TOTP enrollment with a live code and returns the one-time
 * recovery codes. MFA is enabled only after this succeeds.
 */
import { defineEventHandler, readBody } from 'h3'
import { requireUser } from '~/server/utils/auth/rbac'
import { parseBody } from '~/server/utils/validation'
import { mfaConfirmSchema } from '~/shared/schemas'
import { confirmMfaEnrollment } from '~/server/services/mfa'
import { writeAudit } from '~/server/utils/audit'

export default defineEventHandler(async (event) => {
  const auth = requireUser(event)
  const { code } = parseBody(mfaConfirmSchema, await readBody(event))
  const result = await confirmMfaEnrollment(
    auth.user.id,
    code,
    useRuntimeConfig(event).sessionSecret,
  )
  await writeAudit(event, {
    userId: auth.user.id,
    action: 'auth.mfa.enrolled',
    resource: 'auth',
    resourceId: auth.user.id,
    description: 'Two-factor authentication enabled (TOTP).',
  })
  return result
})
