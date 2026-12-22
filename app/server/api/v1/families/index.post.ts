/** POST /api/v1/families */
import { defineEventHandler, readBody, setResponseStatus } from 'h3'
import { requirePermission } from '~/server/utils/auth/rbac'
import { parseBody } from '~/server/utils/validation'
import { familyCreateSchema } from '~/shared/schemas'
import { createFamily } from '~/server/services/families'
import { writeAudit } from '~/server/utils/audit'

export default defineEventHandler(async (event) => {
  const auth = requirePermission(event, 'families.manage')
  const data = parseBody(familyCreateSchema, await readBody(event))
  const family = await createFamily(data)
  await writeAudit(event, {
    userId: auth.user.id,
    action: 'family.create',
    resource: 'family',
    resourceId: family.id,
    description: `Created family ${family.familyNumber}.`,
  })
  setResponseStatus(event, 201)
  return family
})
