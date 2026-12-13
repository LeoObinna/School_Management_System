/** PATCH /api/v1/id-cards/:id — advance the card lifecycle */
import { defineEventHandler, getRouterParam, readBody } from 'h3'
import { requirePermission } from '~/server/utils/auth/rbac'
import { parseBody, parseInput } from '~/server/utils/validation'
import { idCardUpdateSchema, idParamSchema } from '~/shared/schemas'
import { updateIdCard } from '~/server/services/enrolment'
import { writeAudit } from '~/server/utils/audit'

export default defineEventHandler(async (event) => {
  const auth = requirePermission(event, 'id_cards.manage')
  const { id } = parseInput(idParamSchema, { id: getRouterParam(event, 'id') })
  const data = parseBody(idCardUpdateSchema, await readBody(event))
  const card = await updateIdCard(id, data)
  await writeAudit(event, {
    userId: auth.user.id,
    action: 'id_card.status.update',
    resource: 'id_card',
    resourceId: id,
    description: `ID card ${card.cardNumber} moved to ${card.status}.`,
  })
  return card
})
