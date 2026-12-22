/**
 * POST /api/v1/imports/:id/commit — write the valid staged rows: pupils,
 * guardians, families, enrolments and opening balances.
 */
import { defineEventHandler, getRouterParam } from 'h3'
import { requirePermission } from '~/server/utils/auth/rbac'
import { parseInput } from '~/server/utils/validation'
import { importJobIdParamSchema } from '~/shared/schemas'
import { commitImportJob, importNeedsBilling } from '~/server/services/imports'
import { getFinanceActor } from '~/server/services/finance'
import { smsForbidden } from '~/server/utils/http-errors'
import { writeAudit } from '~/server/utils/audit'

export default defineEventHandler(async (event) => {
  const auth = requirePermission(event, 'imports.manage')
  const { id } = parseInput(importJobIdParamSchema, {
    id: getRouterParam(event, 'id'),
  })
  // Opening balances are bills: committing them needs billing rights too.
  let finance = null
  if (await importNeedsBilling(id)) {
    if (!auth.permissions.includes('invoices.create') || !auth.permissions.includes('invoices.update')) {
      throw smsForbidden('This batch has opening balances. Committing it needs permission to create and issue bills.')
    }
    finance = await getFinanceActor(auth)
  }
  const job = await commitImportJob(id, { userId: auth.user.id, finance })
  // Counts only: names, phones and balances stay out of the audit log.
  await writeAudit(event, {
    userId: auth.user.id,
    action: 'import.job.commit',
    resource: 'import_job',
    resourceId: job.id,
    description: `Committed import "${job.filename}": ${job.created?.pupils ?? job.committedRows} pupils, ${job.created?.guardians ?? 0} new guardians, ${job.created?.families ?? 0} new families, ${job.created?.openingBalances ?? 0} opening balances.`,
    metadata: { ...(job.created ?? {}), committedRows: job.committedRows },
  })
  return job
})
