/**
 * POST /api/v1/auth/phone/set-password
 *
 * Public. Uses the token from verify-code to set the account password,
 * then signs the person in. From then on they sign in with their phone
 * number and this password.
 */
import { defineEventHandler, readBody } from 'h3'
import { parseBody } from '~/server/utils/validation'
import { phoneSetPasswordSchema } from '~/shared/schemas'
import { setPasswordWithPhoneToken } from '~/server/services/phone-login'
import { writeAudit } from '~/server/utils/audit'

export default defineEventHandler(async (event) => {
  const data = parseBody(phoneSetPasswordSchema, await readBody(event))
  const { userId, ...session } = await setPasswordWithPhoneToken(
    event,
    data.token,
    data.password,
    Boolean(data.remember),
  )
  await writeAudit(event, {
    userId,
    action: 'auth.password.set_by_phone',
    resource: 'auth',
    resourceId: userId,
    description: 'Password set after phone code; signed in.',
  })
  return session
})
