/** POST /api/v1/documents/:id/signed-url — short-lived access link. */
import { defineEventHandler, getRouterParam, readBody } from 'h3'
import { requirePermission } from '~/server/utils/auth/rbac'
import { parseBody } from '~/server/utils/validation'
import { documentSignedUrlSchema } from '~/shared/schemas'
import { resolveActorProfile } from '~/server/utils/auth/actor'
import {
  assertDocumentDownloadAllowed,
  assertDownloadConsent,
  getDocumentForActor,
  recordDocumentAccess,
} from '~/server/services/documents'
import { signDownloadToken } from '~/server/utils/documents/crypto'
import { DOCUMENT_SIGNED_URL_TTL_SECONDS } from '~/shared/utils/document-security-policy'
import type { DocumentSignedUrl } from '~/shared/types'

export default defineEventHandler(async (event) => {
  const auth = requirePermission(event, 'documents.view')
  const id = getRouterParam(event, 'id')!
  const input = parseBody(
    documentSignedUrlSchema,
    (await readBody(event)) ?? {},
  )
  const actor = await resolveActorProfile(event, 'documents.manage')
  const access = await getDocumentForActor(id, actor)

  try {
    assertDocumentDownloadAllowed(access.document, auth.roles)
    await assertDownloadConsent(access.document, actor)
  } catch (error) {
    await recordDocumentAccess({
      documentId: access.document.id,
      documentTitle: access.document.title,
      userId: auth.user.id,
      action: 'download',
      outcome: 'denied',
      detail: 'signed-url denied',
    })
    throw error
  }

  const ttlSeconds =
    input.ttlSeconds ?? DOCUMENT_SIGNED_URL_TTL_SECONDS
  const expiresAt = new Date(Date.now() + ttlSeconds * 1000).toISOString()
  const token = await signDownloadToken(
    { documentId: id, userId: auth.user.id, expiresAt },
    useRuntimeConfig(event).sessionSecret,
  )

  await recordDocumentAccess({
    documentId: id,
    documentTitle: access.document.title,
    userId: auth.user.id,
    action: 'view',
    detail: `signed-url issued for ${ttlSeconds}s`,
  })

  return {
    token,
    url: `/api/v1/documents/${id}/download?token=${encodeURIComponent(token)}`,
    expiresAt,
  } satisfies DocumentSignedUrl
})
