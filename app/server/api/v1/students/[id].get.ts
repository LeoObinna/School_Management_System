/** GET /api/v1/students/:id */
import { defineEventHandler, getRouterParam } from 'h3'
import { requirePermission } from '~/server/utils/auth/rbac'
import {
  canReadStudentRow,
  resolvePeopleAccess,
  STUDENT_DIRECTORY_STAFF_PERMISSIONS,
} from '~/server/utils/auth/people-access'
import { smsForbidden } from '~/server/utils/http-errors'
import { projectStudent, studentScopeForRoles } from '~/server/utils/people-projections'
import { parseInput } from '~/server/utils/validation'
import { idParamSchema } from '~/shared/schemas'
import { getStudentOrThrow } from '~/server/services/people'

export default defineEventHandler(async (event) => {
  const auth = requirePermission(event, 'students.view')
  const { id } = parseInput(idParamSchema, { id: getRouterParam(event, 'id') })
  const student = await getStudentOrThrow(id)
  // Parents may read only their linked children, teachers only students
  // in their classes (README §7 row-level rule).
  const access = await resolvePeopleAccess(event, STUDENT_DIRECTORY_STAFF_PERMISSIONS)
  if (!canReadStudentRow(access, student)) {
    throw smsForbidden('You do not have access to this student.')
  }
  // Minimum-data principle: column projection by role (Phase 1 Step 7).
  return projectStudent(student, studentScopeForRoles(auth.roles))
})
