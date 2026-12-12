/** POST /api/v1/documents/:id/new-version (multipart) — §7.1 rule 4. */
import { defineEventHandler, getRouterParam, setResponseStatus } from 'h3'
import { requirePermission } from '~/server/utils/auth/rbac'
import { parseBody } from '~/server/utils/validation'
import { documentCreateSchema } from '~/shared/schemas'
import { resolveActorProfile } from '~/server/utils/auth/actor'
import { createDocumentVersion } from '~/server/services/documents'
import { formString, readUpload } from '~/server/utils/multipart'
import { buildObjectKey, deleteObject, putObject } from '~/server/utils/storage'
import { smsFieldError } from '~/server/utils/http-errors'
import { writeAudit } from '~/server/utils/audit'

export default defineEventHandler(async (event) => {
  const auth = requirePermission(event, 'documents.manage')
  const id = getRouterParam(event, 'id')!
  const actor = await resolveActorProfile(event, 'documents.manage')
  const { file, meta, form } = await readUpload(event, 'school_document')

  const title = formString(form, 'title')
  if (!title) throw smsFieldError('title', 'Title is required.')
  const objectKey = buildObjectKey(
    'documents',
    ['versions', id],
    meta.fileName,
    crypto.randomUUID(),
  )
  const data = parseBody(documentCreateSchema, {
    title,
    description: formString(form, 'description') ?? null,
    category: formString(form, 'category') ?? null,
    visibility: (formString(form, 'visibility') as 'staff' | 'admin') || 'staff',
    confidentialityLevel:
      (formString(form, 'confidentialityLevel') as
        | 'public'
        | 'internal'
        | 'restricted'
        | 'confidential') || 'internal',
    objectKey,
    fileName: meta.fileName,
    mimeType: meta.mimeType,
    sizeBytes: meta.sizeBytes,
  })
  await putObject(event, objectKey, await file.arrayBuffer(), meta.mimeType)
  try {
    const document = await createDocumentVersion(id, data, actor)
    await writeAudit(event, {
      userId: auth.user.id,
      action: 'document.new_version',
      resource: 'document',
      resourceId: document.id,
      description: `Uploaded version ${document.version} of "${document.title}".`,
    })
    setResponseStatus(event, 201)
    return document
  } catch (e) {
    await deleteObject(event, objectKey)
    throw e
  }
})
