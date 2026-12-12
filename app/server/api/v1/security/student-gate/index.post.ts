/** POST /api/v1/security/student-gate — record drop-off or pick-up. */
import { defineEventHandler, readBody, setResponseStatus } from 'h3'
import { requirePermission } from '~/server/utils/auth/rbac'
import { parseBody } from '~/server/utils/validation'
import { studentGateLogCreateSchema } from '~/shared/schemas'
import { resolveActorProfile } from '~/server/utils/auth/actor'
import { recordStudentGateLog } from '~/server/services/security'
import { writeAudit } from '~/server/utils/audit'

export default defineEventHandler(async (event) => {
  const auth = requirePermission(event, 'security.student_gate.manage')
  const actor = await resolveActorProfile(event, 'security.student_gate.manage')
  const input = parseBody(studentGateLogCreateSchema, await readBody(event))
  const log = await recordStudentGateLog(input, actor)
  await writeAudit(event, {
    userId: auth.user.id,
    action: 'security.student_gate',
    resource: 'student_gate_log',
    resourceId: log.id,
    description: `${input.direction === 'in' ? 'Drop-off' : 'Pick-up'}: ${log.studentName}.`,
  })
  setResponseStatus(event, 201)
  return log
})
