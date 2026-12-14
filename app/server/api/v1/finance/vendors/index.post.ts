/** POST /api/v1/finance/vendors */
import { defineEventHandler, readBody, setResponseStatus } from 'h3'
import { requirePermission } from '~/server/utils/auth/rbac'
import { parseBody } from '~/server/utils/validation'
import { vendorCreateSchema } from '~/shared/schemas'
import { createVendor } from '~/server/services/expenses'
import { writeAudit } from '~/server/utils/audit'

export default defineEventHandler(async (event) => {
  const auth = requirePermission(event, 'vendors.manage')
  const data = parseBody(vendorCreateSchema, await readBody(event))
  const vendor = await createVendor(data)
  await writeAudit(event, {
    userId: auth.user.id,
    action: 'vendor.create',
    resource: 'vendor',
    resourceId: vendor.id,
    description: `Created vendor ${vendor.name}.`,
  })
  setResponseStatus(event, 201)
  return vendor
})
