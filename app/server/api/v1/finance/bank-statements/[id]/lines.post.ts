/** POST /api/v1/finance/bank-statements/{id}/lines */
import {
  defineEventHandler,
  getRouterParam,
  readBody,
  setResponseStatus,
} from 'h3'
import { requirePermission } from '~/server/utils/auth/rbac'
import { parseBody, parseInput } from '~/server/utils/validation'
import { bankLineCreateSchema, idParamSchema } from '~/shared/schemas'
import { addStatementLine } from '~/server/services/reconciliation'
import { writeAudit } from '~/server/utils/audit'

export default defineEventHandler(async (event) => {
  const auth = requirePermission(event, 'reconciliation.manage')
  const { id } = parseInput(idParamSchema, {
    id: getRouterParam(event, 'id'),
  })
  const data = parseBody(bankLineCreateSchema, await readBody(event))
  const line = await addStatementLine(id, data)
  await writeAudit(event, {
    userId: auth.user.id,
    action: 'bank_statement.line.create',
    resource: 'bank_statement_line',
    resourceId: line.id,
    description: `Recorded statement line "${line.description}" (${line.amountKobo} kobo).`,
  })
  setResponseStatus(event, 201)
  return line
})
