/** POST /api/v1/admissions/:id/offer/decline */
import { defineEventHandler, getRouterParam, readBody } from 'h3'
import { requirePermission } from '~/server/utils/auth/rbac'
import { parseBody, parseInput } from '~/server/utils/validation'
import { idParamSchema, offerResponseSchema } from '~/shared/schemas'
import { respondToOffer } from '~/server/services/admission-offers'
import { getApplication } from '~/server/services/admissions'
import { writeAudit } from '~/server/utils/audit'

export default defineEventHandler(async (event) => {
  const auth = requirePermission(event, 'admissions.offers.manage')
  const { id } = parseInput(idParamSchema, {
    id: getRouterParam(event, 'id'),
  })
  const data = parseBody(offerResponseSchema, (await readBody(event)) ?? {})
  await respondToOffer(id, 'decline', data.notes, { userId: auth.user.id })
  const application = await getApplication(id)
  await writeAudit(event, {
    userId: auth.user.id,
    action: 'admission.offer.decline',
    resource: 'admission_application',
    resourceId: id,
    description: `Recorded offer decline for ${application.applicationNumber}.`,
  })
  return application
})
