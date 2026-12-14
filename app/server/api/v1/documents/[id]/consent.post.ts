/** POST /api/v1/documents/:id/consent — grant or revoke guardian consent. */
import { defineEventHandler, getRouterParam, readBody, setResponseStatus } from 'h3'
import { requirePermission } from '~/server/utils/auth/rbac'
import { parseBody } from '~/server/utils/validation'
import { documentConsentSchema } from '~/shared/schemas'
import { resolveActorProfile } from '~/server/utils/auth/actor'
import { setDocumentConsent } from '~/server/services/documents'
import { writeAudit } from '~/server/utils/audit'

export default defineEventHandler(async (event) => {
  const auth = requirePermission(event, 'consent.manage')
  const id = getRouterParam(event, 'id')!
  const actor = await resolveActorProfile(event, 'documents.manage')
  const input = parseBody(
    documentConsentSchema,
    (await readBody(event)) ?? {},
  )
  const consent = await setDocumentConsent(id, input, actor)
  await writeAudit(event, {
    userId: auth.user.id,
    action: 'document.consent',
    resource: 'document',
    resourceId: id,
    description: `Guardian consent ${input.status} for document ${id}.`,
  })
  setResponseStatus(event, 201)
  return consent
})
