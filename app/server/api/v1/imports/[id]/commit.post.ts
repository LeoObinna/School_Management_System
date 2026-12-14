/** POST /api/v1/imports/:id/commit — write the valid staged rows. */
import { defineEventHandler, getRouterParam } from 'h3'
import { requirePermission } from '~/server/utils/auth/rbac'
import { parseInput } from '~/server/utils/validation'
import { importJobIdParamSchema } from '~/shared/schemas'
import { commitImportJob } from '~/server/services/imports'
import { writeAudit } from '~/server/utils/audit'

export default defineEventHandler(async (event) => {
  const auth = requirePermission(event, 'imports.manage')
  const { id } = parseInput(importJobIdParamSchema, {
    id: getRouterParam(event, 'id'),
  })
  const job = await commitImportJob(id, { userId: auth.user.id })
  await writeAudit(event, {
    userId: auth.user.id,
    action: 'import.job.commit',
    resource: 'import_job',
    resourceId: job.id,
    description: `Committed CSV import "${job.filename}" (${job.committedRows} student records).`,
    metadata: { committedRows: job.committedRows },
  })
  return job
})
