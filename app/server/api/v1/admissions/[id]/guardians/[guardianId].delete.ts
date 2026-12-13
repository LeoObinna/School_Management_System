/** DELETE /api/v1/admissions/:id/guardians/:guardianId (deactivates) */
import { defineEventHandler, getRouterParam } from 'h3'
import { z } from 'zod'
import { requirePermission } from '~/server/utils/auth/rbac'
import { parseInput } from '~/server/utils/validation'
import { uuidSchema } from '~/shared/schemas'
import { deactivateGuardian } from '~/server/services/admission-guardians'
import { writeAudit } from '~/server/utils/audit'

const paramsSchema = z.object({ id: uuidSchema, guardianId: uuidSchema })

export default defineEventHandler(async (event) => {
  const auth = requirePermission(event, 'admissions.guardians.manage')
  const { id, guardianId } = parseInput(paramsSchema, {
    id: getRouterParam(event, 'id'),
    guardianId: getRouterParam(event, 'guardianId'),
  })
  const guardians = await deactivateGuardian(id, guardianId)
  await writeAudit(event, {
    userId: auth.user.id,
    action: 'admission.guardian.deactivate',
    resource: 'admission_guardian',
    resourceId: guardianId,
    description: `Deactivated guardian on application ${id}.`,
  })
  return { guardians }
})
