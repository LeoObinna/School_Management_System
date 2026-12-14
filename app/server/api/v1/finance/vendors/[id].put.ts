/** PUT /api/v1/finance/vendors/{id} */
import { defineEventHandler, getRouterParam, readBody } from 'h3'
import { requirePermission } from '~/server/utils/auth/rbac'
import { parseBody, parseInput } from '~/server/utils/validation'
import { idParamSchema, vendorUpdateSchema } from '~/shared/schemas'
import { updateVendor } from '~/server/services/expenses'
import { writeAudit } from '~/server/utils/audit'

export default defineEventHandler(async (event) => {
  const auth = requirePermission(event, 'vendors.manage')
  const { id } = parseInput(idParamSchema, {
    id: getRouterParam(event, 'id'),
  })
  const data = parseBody(vendorUpdateSchema, await readBody(event))
  const vendor = await updateVendor(id, data)
  await writeAudit(event, {
    userId: auth.user.id,
    action: 'vendor.update',
    resource: 'vendor',
    resourceId: id,
    description: `Updated vendor ${vendor.name}.`,
  })
  return vendor
})
