/** POST /api/v1/enrollments/promotions — run year-end promotion/repeat. */
import { defineEventHandler, readBody } from 'h3'
import { requirePermission } from '~/server/utils/auth/rbac'
import { parseBody } from '~/server/utils/validation'
import { promotionRunSchema } from '~/shared/schemas'
import { resolveActorProfile } from '~/server/utils/auth/actor'
import { promoteStudents } from '~/server/services/promotions'
import { writeAudit } from '~/server/utils/audit'

export default defineEventHandler(async (event) => {
  const auth = requirePermission(event, 'enrollments.update')
  const actor = await resolveActorProfile(event, 'enrollments.update')
  const input = parseBody(promotionRunSchema, await readBody(event))
  const result = await promoteStudents(input, actor)
  await writeAudit(event, {
    userId: auth.user.id,
    action: 'enrollments.promote',
    resource: 'student_enrollment',
    description: `Promotion run: ${result.promoted} promoted, ${result.repeated} repeated, ${result.graduated} graduated, ${result.transferred} transferred, ${result.skipped} skipped.`,
  })
  return result
})
