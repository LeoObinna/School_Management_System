/**
 * POST /api/v1/public/admissions/documents — applicant document upload
 * (multipart).
 *
 * Unauthenticated applicants attach required documents after applying.
 * Ownership is proven with the same factors as the public status check
 * (application number + guardian email or phone); every mismatch is the
 * same generic 404. Rate limited per IP (`public-admission-document`,
 * 10 / hour). Upload bytes are validated and stored like staff uploads.
 */
import {
  createError,
  defineEventHandler,
  getRequestIP,
  setResponseHeader,
  setResponseStatus,
} from 'h3'
import { admissionStatusQuerySchema, documentTypeSchema } from '~/shared/schemas'
import {
  addDocument,
  resolvePublicApplicationId,
} from '~/server/services/admissions'
import { checkRateLimit } from '~/server/utils/auth/throttle'
import { formString, readUpload } from '~/server/utils/multipart'
import {
  buildObjectKey,
  deleteObject,
  putObject,
} from '~/server/utils/storage'
import { smsFieldError } from '~/server/utils/http-errors'

export default defineEventHandler(async (event) => {
  const ip = getRequestIP(event, { xForwardedFor: true }) ?? 'unknown'
  const limit = await checkRateLimit(event, 'public-admission-document', ip)
  if (!limit.allowed) {
    setResponseHeader(event, 'Retry-After', limit.retryAfterSeconds)
    throw createError({
      statusCode: 429,
      statusMessage: 'Too Many Requests',
      message: 'Too many uploads. Please try again later or contact the school office.',
    })
  }

  const { form, file, meta } = await readUpload(event, 'admission_document')

  const parsedQuery = admissionStatusQuerySchema.safeParse({
    applicationNumber: formString(form, 'applicationNumber'),
    guardianEmail: formString(form, 'guardianEmail') || undefined,
    guardianPhone: formString(form, 'guardianPhone') || undefined,
  })
  if (!parsedQuery.success) {
    throw smsFieldError(
      'applicationNumber',
      'Enter the application number and the guardian email or phone used on the application.',
    )
  }

  const parsedType = documentTypeSchema.safeParse(
    formString(form, 'documentType'),
  )
  if (!parsedType.success) {
    throw smsFieldError('documentType', 'Document type is required.')
  }

  const applicationId = await resolvePublicApplicationId(parsedQuery.data)

  const objectKey = buildObjectKey(
    'admissions/documents',
    [applicationId],
    meta.fileName,
    crypto.randomUUID(),
  )
  await putObject(event, objectKey, await file.arrayBuffer(), meta.mimeType)

  try {
    const application = await addDocument(
      applicationId,
      {
        documentType: parsedType.data,
        objectKey,
        fileName: meta.fileName,
        mimeType: meta.mimeType,
        sizeBytes: meta.sizeBytes,
      },
    )
    setResponseStatus(event, 201)
    return {
      uploaded: true,
      documentCount: application.documents.length,
      status: application.status,
    }
  } catch (e) {
    // Avoid orphan bytes when the metadata write fails.
    await deleteObject(event, objectKey)
    throw e
  }
})
