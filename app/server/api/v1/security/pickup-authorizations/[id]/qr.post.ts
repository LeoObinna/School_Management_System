/** POST /api/v1/security/pickup-authorizations/:id/qr — issue QR. */
import { defineEventHandler, getRouterParam, readBody, setResponseStatus } from 'h3'
import { requireAnyPermission } from '~/server/utils/auth/rbac'
import { parseBody, parseInput } from '~/server/utils/validation'
import { idParamSchema, pickupQrIssueSchema } from '~/shared/schemas'
import { resolveActorProfile } from '~/server/utils/auth/actor'
import { issuePickupQr } from '~/server/services/security'
import { writeAudit } from '~/server/utils/audit'

export default defineEventHandler(async (event) => {
  // Guards/admins manage authorisations; a parent may generate the QR for
  // an approved pick-up person they created.
  const auth = requireAnyPermission(event, [
    'security.pickup.manage',
    'security.pickup.request',
  ])
  const actor = await resolveActorProfile(event, 'security.pickup.manage')
  const { id } = parseInput(idParamSchema, { id: getRouterParam(event, 'id') })
  const body = parseBody(pickupQrIssueSchema, (await readBody(event)) ?? {})
  const credential = await issuePickupQr(id, body, actor)
  await writeAudit(event, {
    userId: auth.user.id,    action: 'security.pickup.qr.issue',
    resource: 'pickup_authorization',
    resourceId: id,
    description: `Issued a QR credential for ${credential.personName}.`,
  })
  setResponseStatus(event, 201)
  return credential
})
