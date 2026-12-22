/** GET /api/v1/students/:id/emergency-contacts */
import { defineEventHandler, getRouterParam } from 'h3'
import { requirePermission } from '~/server/utils/auth/rbac'
import {
  canReadStudentRow,
  resolvePeopleAccess,
} from '~/server/utils/auth/people-access'
import { smsForbidden } from '~/server/utils/http-errors'
import { parseInput } from '~/server/utils/validation'
import { idParamSchema } from '~/shared/schemas'
import { getStudentOrThrow } from '~/server/services/people'
import { listEmergencyContacts } from '~/server/services/people-records'

export default defineEventHandler(async (event) => {
  requirePermission(event, 'students.view')
  const { id } = parseInput(idParamSchema, { id: getRouterParam(event, 'id') })
  const student = await getStudentOrThrow(id)
  // Same row rule as the pupil record: staff, the pupil's guardians and
  // the pupil's teachers.
  const access = await resolvePeopleAccess(event, 'students.create')
  if (!canReadStudentRow(access, student)) {
    throw smsForbidden('You do not have access to this student.')
  }
  return listEmergencyContacts(id)
})
