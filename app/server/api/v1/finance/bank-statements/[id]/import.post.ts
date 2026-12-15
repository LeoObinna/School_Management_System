/** POST /api/v1/finance/bank-statements/:id/import — CSV import + auto-match. */
import { defineEventHandler, getRouterParam, readBody } from 'h3'
import { z } from 'zod'
import { requirePermission } from '~/server/utils/auth/rbac'
import { parseBody, parseInput } from '~/server/utils/validation'
import { idParamSchema } from '~/shared/schemas'
import { importBankStatementCsv } from '~/server/services/bank-import'
import { writeAudit } from '~/server/utils/audit'

const importSchema = z.object({
  csv: z.string().min(1).max(2_000_000),
})

export default defineEventHandler(async (event) => {
  const auth = requirePermission(event, 'reconciliation.manage')
  const { id } = parseInput(idParamSchema, {
    id: getRouterParam(event, 'id'),
  })
  const input = parseBody(importSchema, await readBody(event))
  const result = await importBankStatementCsv(id, input.csv, auth.user.id)
  await writeAudit(event, {
    userId: auth.user.id,
    action: 'bank_statement.import',
    resource: 'bank_statement',
    resourceId: id,
    description: `Imported ${result.imported} statement line(s); ${result.autoMatched} auto-matched, ${result.unmatched} left unmatched.`,
  })
  return result
})
