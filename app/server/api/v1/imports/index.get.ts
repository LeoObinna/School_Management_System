/** GET /api/v1/imports — staged import batches (admin). */
import { defineEventHandler, getQuery } from 'h3'
import { requirePermission } from '~/server/utils/auth/rbac'
import { parseQueryData } from '~/server/utils/validation'
import { importJobListQuerySchema } from '~/shared/schemas'
import { listImportJobs } from '~/server/services/imports'

export default defineEventHandler(async (event) => {
  requirePermission(event, 'imports.manage')
  const query = parseQueryData(importJobListQuerySchema, getQuery(event))
  return listImportJobs(query)
})
