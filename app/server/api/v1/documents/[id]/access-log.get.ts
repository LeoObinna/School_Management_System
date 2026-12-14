/** GET /api/v1/documents/:id/access-log — document access audit trail. */
import { defineEventHandler, getQuery, getRouterParam } from 'h3'
import { requirePermission } from '~/server/utils/auth/rbac'
import { parseInput, parseQueryData } from '~/server/utils/validation'
import {
  documentAccessLogQuerySchema,
  idParamSchema,
} from '~/shared/schemas'
import { listDocumentAccessLogs } from '~/server/services/documents'

export default defineEventHandler(async (event) => {
  requirePermission(event, 'documents.retention.manage')
  const { id } = parseInput(idParamSchema, {
    id: getRouterParam(event, 'id'),
  })
  const query = parseQueryData(
    documentAccessLogQuerySchema,
    getQuery(event),
  )
  return {
    data: await listDocumentAccessLogs(id, query.limit ?? 100),
  }
})
