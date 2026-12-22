/** GET /api/v1/students/:id/profile — scoped staff/teacher/parent profile */
import { defineEventHandler, getRouterParam } from 'h3'
import { requirePermission } from '~/server/utils/auth/rbac'
import {
  canReadStudentRow,
  resolvePeopleAccess,
} from '~/server/utils/auth/people-access'
import { smsForbidden } from '~/server/utils/http-errors'
import { projectStudent, studentScopeForRoles } from '~/server/utils/people-projections'
import { parseInput } from '~/server/utils/validation'
import { idParamSchema } from '~/shared/schemas'
import { getStudentProfile } from '~/server/services/people'

export default defineEventHandler(async (event) => {
  const auth = requirePermission(event, 'students.view')
  const { id } = parseInput(idParamSchema, { id: getRouterParam(event, 'id') })
  const profile = await getStudentProfile(id)
  const access = await resolvePeopleAccess(event, 'students.create')
  if (!canReadStudentRow(access, profile.student)) {
    throw smsForbidden('You do not have access to this student.')
  }
  // Same minimum-data projection as GET /students/:id: a teacher must not
  // receive the address, religion or NIN through the profile view.
  return {
    ...profile,
    student: projectStudent(profile.student, studentScopeForRoles(auth.roles)),
  }
})
