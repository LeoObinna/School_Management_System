/** GET /api/v1/finance/bank-statements */
import { defineEventHandler, getQuery } from 'h3'
import { requirePermission } from '~/server/utils/auth/rbac'
import { parseQueryData } from '~/server/utils/validation'
import { bankStatementListQuerySchema } from '~/shared/schemas'
import { listBankStatements } from '~/server/services/reconciliation'

export default defineEventHandler(async (event) => {
  requirePermission(event, 'reconciliation.view')
  const query = parseQueryData(bankStatementListQuerySchema, getQuery(event))
  return listBankStatements(query)
})
