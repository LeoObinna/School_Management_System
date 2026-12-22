/** PUT /api/v1/staff/:id/hr-record — create or update the HR record. */
import { defineEventHandler, getRouterParam, readBody } from 'h3'
import { requirePermission } from '~/server/utils/auth/rbac'
import { parseBody, parseInput } from '~/server/utils/validation'
import { idParamSchema, staffHrRecordSchema } from '~/shared/schemas'
import { changedFieldNames, saveStaffHrRecord } from '~/server/services/people-records'
import { writeAudit } from '~/server/utils/audit'

export default defineEventHandler(async (event) => {
  const auth = requirePermission(event, 'staff.hr_records.manage')
  const { id } = parseInput(idParamSchema, { id: getRouterParam(event, 'id') })
  const data = parseBody(staffHrRecordSchema, await readBody(event))
  const record = await saveStaffHrRecord(id, data, auth.user.id)
  // Field names only: NIN, bank and tax values never enter the audit log.
  await writeAudit(event, {
    userId: auth.user.id,
    action: 'staff.hr_record.update',
    resource: 'staff',
    resourceId: id,
    description: `Updated HR record fields: ${changedFieldNames(data).join(', ')}.`,
  })
  return record
})
