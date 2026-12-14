/**
 * POST /api/v1/imports — stage a CSV batch.
 *
 * The upload is parsed and validated here; no student record is written
 * until the operator reviews the batch and commits it.
 */
import { defineEventHandler, readBody, setResponseStatus } from 'h3'
import { requirePermission } from '~/server/utils/auth/rbac'
import { parseBody } from '~/server/utils/validation'
import { importJobCreateSchema } from '~/shared/schemas'
import { createImportJob } from '~/server/services/imports'
import { writeAudit } from '~/server/utils/audit'

export default defineEventHandler(async (event) => {
  const auth = requirePermission(event, 'imports.manage')
  const data = parseBody(importJobCreateSchema, await readBody(event))
  const job = await createImportJob(data, { userId: auth.user.id })
  await writeAudit(event, {
    userId: auth.user.id,
    action: 'import.job.create',
    resource: 'import_job',
    resourceId: job.id,
    description: `Staged CSV import "${job.filename}" (${job.validRows} valid, ${job.errorRows} errors).`,
    metadata: {
      filename: job.filename,
      totalRows: job.totalRows,
      validRows: job.validRows,
      errorRows: job.errorRows,
    },
  })
  setResponseStatus(event, 201)
  return job
})
