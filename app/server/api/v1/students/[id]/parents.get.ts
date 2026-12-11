/** GET /api/v1/students/:id/parents */
import { defineEventHandler, getRouterParam } from 'h3'
import { requirePermission } from '~/server/utils/auth/rbac'
import {
  canReadStudentRow,
  resolvePeopleAccess,
} from '~/server/utils/auth/people-access'
import { smsForbidden } from '~/server/utils/http-errors'
import { parseInput } from '~/server/utils/validation'
import { idParamSchema } from '~/shared/schemas'
import { getStudentOrThrow, listStudentParents } from '~/server/services/people'

export default defineEventHandler(async (event) => {
  requirePermission(event, 'students.view')
  const { id } = parseInput(idParamSchema, { id: getRouterParam(event, 'id') })
  const student = await getStudentOrThrow(id)
  // Guardian contact details are personal data: apply the same
  // row-level check as the student record itself.
  const access = await resolvePeopleAccess(event, 'students.create')
  if (!canReadStudentRow(access, student)) {
    throw smsForbidden('You do not have access to this student.')
  }
  return { data: await listStudentParents(id) }
})
