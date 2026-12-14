/** GET /api/v1/imports/:id — one batch with its staging ledger. */
import { defineEventHandler, getRouterParam } from 'h3'
import { requirePermission } from '~/server/utils/auth/rbac'
import { parseInput } from '~/server/utils/validation'
import { importJobIdParamSchema } from '~/shared/schemas'
import { getImportJob } from '~/server/services/imports'

export default defineEventHandler(async (event) => {
  requirePermission(event, 'imports.manage')
  const { id } = parseInput(importJobIdParamSchema, {
    id: getRouterParam(event, 'id'),
  })
  return getImportJob(id)
})
