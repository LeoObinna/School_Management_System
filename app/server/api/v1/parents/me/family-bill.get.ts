/** GET /api/v1/parents/me/family-bill — the guardian's combined bill. */
import { defineEventHandler, getQuery } from 'h3'
import { requirePermission } from '~/server/utils/auth/rbac'
import { parseInput } from '~/server/utils/validation'
import { familyStatementQuerySchema } from '~/shared/schemas'
import { guardianFamilyStatement } from '~/server/services/billing'

export default defineEventHandler(async (event) => {
  // Only the guardian's own family, and only children whose guardian link
  // allows finance visibility (enforced in the service).
  const auth = requirePermission(event, 'invoices.view')
  const query = parseInput(familyStatementQuerySchema, getQuery(event))
  return guardianFamilyStatement(auth.user.id, query)
})
