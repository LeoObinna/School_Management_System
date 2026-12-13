/** PUT /api/v1/admissions/:id/guardians/:guardianId */
import { defineEventHandler, getRouterParam, readBody } from 'h3'
import { z } from 'zod'
import { requirePermission } from '~/server/utils/auth/rbac'
import { parseBody, parseInput } from '~/server/utils/validation'
import {
  admissionGuardianUpdateSchema,
  uuidSchema,
} from '~/shared/schemas'
import { updateGuardian } from '~/server/services/admission-guardians'
import { writeAudit } from '~/server/utils/audit'

const paramsSchema = z.object({ id: uuidSchema, guardianId: uuidSchema })

export default defineEventHandler(async (event) => {
  const auth = requirePermission(event, 'admissions.guardians.manage')
  const { id, guardianId } = parseInput(paramsSchema, {
    id: getRouterParam(event, 'id'),
    guardianId: getRouterParam(event, 'guardianId'),
  })
  const data = parseBody(
    admissionGuardianUpdateSchema,
    await readBody(event),
  )
  const guardians = await updateGuardian(id, guardianId, data)
  await writeAudit(event, {
    userId: auth.user.id,
    action: 'admission.guardian.update',
    resource: 'admission_guardian',
    resourceId: guardianId,
    description: `Updated guardian on application ${id}.`,
  })
  return { guardians }
})
