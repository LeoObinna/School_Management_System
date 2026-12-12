/** GET /api/v1/documents/expiring — renewal worklist (documents.view). */
import { defineEventHandler, getQuery } from 'h3'
import { z } from 'zod'
import { requirePermission } from '~/server/utils/auth/rbac'
import { parseQueryData } from '~/server/utils/validation'
import { listExpiringDocuments } from '~/server/services/documents'
import { DOCUMENT_EXPIRY_WARNING_DAYS } from '~/shared/utils/document-categories'

const querySchema = z.object({
  days: z.coerce.number().int().min(1).max(365).optional(),
})

export default defineEventHandler(async (event) => {
  requirePermission(event, 'documents.view')
  const query = parseQueryData(querySchema, getQuery(event))
  return {
    data: await listExpiringDocuments(
      query.days ?? DOCUMENT_EXPIRY_WARNING_DAYS,
    ),
  }
})
