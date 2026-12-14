/** POST /api/v1/documents/:id/new-version (multipart) — §7.1 rule 4. */
import { defineEventHandler, getRouterParam, setResponseStatus } from 'h3'
import { requirePermission } from '~/server/utils/auth/rbac'
import { parseBody } from '~/server/utils/validation'
import { documentCreateSchema } from '~/shared/schemas'
import { resolveActorProfile } from '~/server/utils/auth/actor'
import {
  createDocumentVersion,
  evaluateUploadSecurity,
  findDuplicateDocument,
} from '~/server/services/documents'
import { canUploadDocumentCategory } from '~/shared/utils/document-security-policy'
import { formString, readUpload } from '~/server/utils/multipart'
import { buildObjectKey, deleteObject, putObject } from '~/server/utils/storage'
import { smsConflict, smsFieldError, smsForbidden } from '~/server/utils/http-errors'
import { writeAudit } from '~/server/utils/audit'

export default defineEventHandler(async (event) => {
  const auth = requirePermission(event, 'documents.manage')
  const id = getRouterParam(event, 'id')!
  const actor = await resolveActorProfile(event, 'documents.manage')
  const { file, meta, form } = await readUpload(event, 'school_document')

  const title = formString(form, 'title')
  if (!title) throw smsFieldError('title', 'Title is required.')
  const category = formString(form, 'category') ?? null
  const confidentialityLevel =
    (formString(form, 'confidentialityLevel') as
      | 'public'
      | 'internal'
      | 'restricted'
      | 'confidential') || 'internal'

  if (!canUploadDocumentCategory(category, auth.roles)) {
    throw smsForbidden('Your role cannot upload documents in this category.')
  }

  const bytes = new Uint8Array(await file.arrayBuffer())
  const security = await evaluateUploadSecurity({
    bytes,
    category,
    confidentialityLevel,
    keyMaterial: useRuntimeConfig(event).sessionSecret,
  })
  if (security.scan.status !== 'clean') {
    throw smsFieldError(
      'file',
      security.scan.detail ?? 'The file did not pass the security scan.',
    )
  }
  const duplicate = await findDuplicateDocument(security.contentHash, id)
  if (duplicate) {
    throw smsConflict(
      `These bytes already exist as "${duplicate.title}" (v${duplicate.version}).`,
    )
  }

  const objectKey = buildObjectKey(
    'documents',
    ['versions', id],
    meta.fileName,
    crypto.randomUUID(),
  )
  const data = parseBody(documentCreateSchema, {
    title,
    description: formString(form, 'description') ?? null,
    category,
    visibility: (formString(form, 'visibility') as 'staff' | 'admin') || 'staff',
    confidentialityLevel,
    objectKey,
    fileName: meta.fileName,
    mimeType: meta.mimeType,
    sizeBytes: meta.sizeBytes,
  })
  await putObject(event, objectKey, security.storedBytes, meta.mimeType)
  try {
    const document = await createDocumentVersion(id, data, actor, security)
    await writeAudit(event, {
      userId: auth.user.id,
      action: 'document.new_version',
      resource: 'document',
      resourceId: document.id,
      description: `Uploaded version ${document.version} of "${document.title}"; scan=${security.scanStatus}.`,
    })
    setResponseStatus(event, 201)
    return document
  } catch (e) {
    await deleteObject(event, objectKey)
    throw e
  }
})
