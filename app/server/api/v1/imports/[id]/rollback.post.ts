/**
 * POST /api/v1/imports/:id/rollback — undo a batch: remove what it
 * created. Refused once its pupils have payments, other bills,
 * attendance, scores or a portal account.
 */
import { defineEventHandler, getRouterParam } from 'h3'
import { requirePermission } from '~/server/utils/auth/rbac'
import { parseInput } from '~/server/utils/validation'
import { importJobIdParamSchema } from '~/shared/schemas'
import { rollbackImportJob } from '~/server/services/imports'
import { writeAudit } from '~/server/utils/audit'

export default defineEventHandler(async (event) => {
  const auth = requirePermission(event, 'imports.manage')
  const { id } = parseInput(importJobIdParamSchema, {
    id: getRouterParam(event, 'id'),
  })
  const job = await rollbackImportJob(id, { userId: auth.user.id })
  await writeAudit(event, {
    userId: auth.user.id,
    action: 'import.job.rollback',
    resource: 'import_job',
    resourceId: job.id,
    description: `Undid import "${job.filename}".`,
    metadata: { ...(job.created ?? {}) },
  })
  return job
})
