/** GET /api/v1/security/attendance-cross-check?date=YYYY-MM-DD */
import { defineEventHandler, getQuery } from 'h3'
import { requirePermission } from '~/server/utils/auth/rbac'
import { parseQueryData } from '~/server/utils/validation'
import { attendanceCrossCheckQuerySchema } from '~/shared/schemas'
import { getAttendanceGateCrossCheck } from '~/server/services/security'

export default defineEventHandler(async (event) => {
  requirePermission(event, 'security.view')
  const query = parseQueryData(attendanceCrossCheckQuerySchema, getQuery(event))
  return getAttendanceGateCrossCheck(query.date)
})
