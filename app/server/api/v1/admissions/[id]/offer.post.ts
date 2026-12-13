/** POST /api/v1/admissions/:id/offer — issue or re-issue the offer */
import { defineEventHandler, getRouterParam, readBody } from 'h3'
import { requirePermission } from '~/server/utils/auth/rbac'
import { parseBody, parseInput } from '~/server/utils/validation'
import { admissionOfferSchema, idParamSchema } from '~/shared/schemas'
import { issueOffer } from '~/server/services/admission-offers'
import { getApplication } from '~/server/services/admissions'
import { writeAudit } from '~/server/utils/audit'

export default defineEventHandler(async (event) => {
  const auth = requirePermission(event, 'admissions.offers.manage')
  const { id } = parseInput(idParamSchema, {
    id: getRouterParam(event, 'id'),
  })
  const data = parseBody(admissionOfferSchema, await readBody(event))
  await issueOffer(id, data, { userId: auth.user.id })
  const application = await getApplication(id)
  await writeAudit(event, {
    userId: auth.user.id,
    action: 'admission.offer.issue',
    resource: 'admission_application',
    resourceId: id,
    description: `Issued admission offer for ${application.applicationNumber}.`,
    metadata: {
      expiresAt: data.expiresAt,
      acceptanceFeeKobo: data.acceptanceFeeKobo,
    },
  })
  return application
})
