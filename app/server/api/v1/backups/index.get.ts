/** GET /api/v1/backups — encrypted backup runs (admin). */
import { defineEventHandler, getQuery } from 'h3'
import { requirePermission } from '~/server/utils/auth/rbac'
import { parseQueryData } from '~/server/utils/validation'
import { backupListQuerySchema } from '~/shared/schemas'
import { backupDepsFromEvent, listBackupRuns } from '~/server/services/backup'

export default defineEventHandler(async (event) => {
  requirePermission(event, 'backup.manage')
  const query = parseQueryData(backupListQuerySchema, getQuery(event))
  return listBackupRuns(backupDepsFromEvent(event), query)
})
