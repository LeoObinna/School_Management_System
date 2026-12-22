/** GET /api/v1/families/:id/statement — the combined family bill. */
import { defineEventHandler, getQuery, getRouterParam } from 'h3'
import { requirePermission } from '~/server/utils/auth/rbac'
import { smsForbidden } from '~/server/utils/http-errors'
import { parseInput } from '~/server/utils/validation'
import { familyStatementQuerySchema, idParamSchema } from '~/shared/schemas'
import { familyStatement } from '~/server/services/billing'

export default defineEventHandler(async (event) => {
  const auth = requirePermission(event, 'families.view')
  if (!auth.permissions.includes('invoices.view')) {
    throw smsForbidden('You do not have access to family bills.')
  }
  const { id } = parseInput(idParamSchema, { id: getRouterParam(event, 'id') })
  const query = parseInput(familyStatementQuerySchema, getQuery(event))
  return familyStatement(id, query)
})
