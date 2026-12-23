/** POST /api/v1/users/:id/unlock — lift an automatic account lock. */
import { defineEventHandler, getRouterParam } from 'h3'
import { requirePermission } from '~/server/utils/auth/rbac'
import { assertCanManageAccount } from '~/server/utils/auth/account-guard'
import { parseInput } from '~/server/utils/validation'
import { idParamSchema } from '~/shared/schemas'
import { unlockUser } from '~/server/services/users'
import { writeAudit } from '~/server/utils/audit'

export default defineEventHandler(async (event) => {
  const auth = requirePermission(event, 'users.update')
  const { id } = parseInput(idParamSchema, { id: getRouterParam(event, 'id') })
  // Lifting the lock on a top account would let repeated password
  // guessing continue, so only the owner may.
  await assertCanManageAccount(auth, id, 'unlock')
  const user = await unlockUser(id)
  await writeAudit(event, {
    userId: auth.user.id,
    action: 'user.unlock',
    resource: 'user',
    resourceId: id,
    description: `Unlocked login for ${user.email}.`,
  })
  return user
})
