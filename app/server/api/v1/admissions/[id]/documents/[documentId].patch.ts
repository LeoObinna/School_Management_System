/** PATCH /api/v1/admissions/:id/documents/:documentId — verify/reject */
import { defineEventHandler, getRouterParam, readBody } from 'h3'
import { z } from 'zod'
import { requirePermission } from '~/server/utils/auth/rbac'
import { parseBody, parseInput } from '~/server/utils/validation'
import { documentCheckSchema, uuidSchema } from '~/shared/schemas'
import { verifyDocument } from '~/server/services/admissions'
import { writeAudit } from '~/server/utils/audit'

const paramsSchema = z.object({ id: uuidSchema, documentId: uuidSchema })

export default defineEventHandler(async (event) => {
  const auth = requirePermission(event, 'admissions.documents.verify')
  const { id, documentId } = parseInput(paramsSchema, {
    id: getRouterParam(event, 'id'),
    documentId: getRouterParam(event, 'documentId'),
  })
  const data = parseBody(documentCheckSchema, await readBody(event))
  const application = await verifyDocument(id, documentId, data, {
    userId: auth.user.id,
  })
  await writeAudit(event, {
    userId: auth.user.id,
    action: `admission.document.${data.status}`,
    resource: 'admission_document',
    resourceId: documentId,
    description: `Marked a document ${data.status} on ${application.applicationNumber}.`,
  })
  return application
})
