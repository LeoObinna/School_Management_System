/** POST /api/v1/admissions/:id/guardians */
import {
  defineEventHandler,
  getRouterParam,
  readBody,
  setResponseStatus,
} from 'h3'
import { requirePermission } from '~/server/utils/auth/rbac'
import { parseBody, parseInput } from '~/server/utils/validation'
import { admissionGuardianSchema, idParamSchema } from '~/shared/schemas'
import { addGuardian } from '~/server/services/admission-guardians'
import { writeAudit } from '~/server/utils/audit'

export default defineEventHandler(async (event) => {
  const auth = requirePermission(event, 'admissions.guardians.manage')
  const { id } = parseInput(idParamSchema, {
    id: getRouterParam(event, 'id'),
  })
  const data = parseBody(admissionGuardianSchema, await readBody(event))
  const guardians = await addGuardian(id, data)
  await writeAudit(event, {
    userId: auth.user.id,
    action: 'admission.guardian.create',
    resource: 'admission_application',
    resourceId: id,
    description: `Added guardian ${data.firstName} ${data.lastName}.`,
    metadata: { guardianCount: guardians.length },
  })
  setResponseStatus(event, 201)
  return { guardians }
})
