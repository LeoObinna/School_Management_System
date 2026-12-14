/**
 * GET /api/v1/documents/:id/download
 *
 * Security gate (Phase 7): category authorization, scan status, guardian
 * consent, at-rest decryption, per-user watermark and an access-audit
 * row for both allowed and denied attempts. An optional signed `token`
 * (issued by /signed-url) authorizes the same request; the session
 * identity must still match the token owner.
 */
import { defineEventHandler, getQuery, getRouterParam } from 'h3'
import { requirePermission } from '~/server/utils/auth/rbac'
import { parseInput, parseQueryData } from '~/server/utils/validation'
import {
  documentDownloadQuerySchema,
  idParamSchema,
} from '~/shared/schemas'
import { resolveActorProfile } from '~/server/utils/auth/actor'
import {
  assertDocumentDownloadAllowed,
  assertDownloadConsent,
  decryptDocumentObject,
  getDocumentForActor,
  recordDocumentAccess,
} from '~/server/services/documents'
import { getObjectBytes, sendObjectBytes } from '~/server/utils/storage'
import { verifyDownloadToken } from '~/server/utils/documents/crypto'
import { isPdfMimeType, watermarkPdf } from '~/server/utils/pdf/watermark'
import { requiresWatermark } from '~/shared/utils/document-security-policy'
import { smsForbidden, smsNotFound } from '~/server/utils/http-errors'

export default defineEventHandler(async (event) => {
  const auth = requirePermission(event, 'documents.view')
  const { id } = parseInput(idParamSchema, {
    id: getRouterParam(event, 'id'),
  })
  const query = parseQueryData(
    documentDownloadQuerySchema,
    getQuery(event),
  )
  const actor = await resolveActorProfile(event, 'documents.manage')
  const config = useRuntimeConfig(event)
  const access = await getDocumentForActor(id, actor)
  const document = access.document

  if (query.token) {
    const claims = await verifyDownloadToken(
      query.token,
      config.sessionSecret,
    )
    if (
      !claims ||
      claims.documentId !== document.id ||
      claims.userId !== auth.user.id
    ) {
      await recordDocumentAccess({
        documentId: document.id,
        documentTitle: document.title,
        userId: auth.user.id,
        action: 'download',
        outcome: 'denied',
        detail: 'invalid or expired signed token',
      })
      throw smsForbidden('This download link is invalid or has expired.')
    }
  }

  try {
    assertDocumentDownloadAllowed(document, auth.roles)
    await assertDownloadConsent(document, actor)
  } catch (error) {
    await recordDocumentAccess({
      documentId: document.id,
      documentTitle: document.title,
      userId: auth.user.id,
      action: 'download',
      outcome: 'denied',
      detail: error instanceof Error ? error.message : 'denied',
    })
    throw error
  }

  const stored = await getObjectBytes(event, access.objectKey)
  if (!stored) {
    throw smsNotFound('Stored file is missing.')
  }
  let bytes = await decryptDocumentObject(
    stored,
    document.encryption,
    config.sessionSecret,
  )

  if (
    requiresWatermark(document.confidentialityLevel) &&
    isPdfMimeType(document.mimeType)
  ) {
    try {
      bytes = await watermarkPdf(bytes, {
        label: `${auth.user.name} <${auth.user.email}>`,
        timestamp: new Date().toISOString(),
      })
    } catch {
      // Watermarking is best-effort; the authorized download proceeds.
    }
  }

  await recordDocumentAccess({
    documentId: document.id,
    documentTitle: document.title,
    userId: auth.user.id,
    action: 'download',
    outcome: 'allowed',
  })

  return sendObjectBytes(
    event,
    bytes,
    document.fileName,
    document.mimeType,
  )
})
