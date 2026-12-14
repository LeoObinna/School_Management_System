/**
 * POST /api/v1/backups — run an encrypted logical backup now.
 *
 * Requires D1, R2 and SESSION_SECRET. The response is the run metadata;
 * the snapshot itself stays encrypted in object storage.
 */
import { defineEventHandler, readBody, setResponseStatus } from 'h3'
import { requirePermission } from '~/server/utils/auth/rbac'
import { parseBody } from '~/server/utils/validation'
import { backupCreateSchema } from '~/shared/schemas'
import { backupDepsFromEvent, createBackup } from '~/server/services/backup'
import { writeAudit } from '~/server/utils/audit'

export default defineEventHandler(async (event) => {
  const auth = requirePermission(event, 'backup.manage')
  const data = parseBody(backupCreateSchema, (await readBody(event)) ?? {})
  const run = await createBackup(backupDepsFromEvent(event), {
    trigger: 'manual',
    createdById: auth.user.id,
    note: data.note ?? null,
  })
  await writeAudit(event, {
    userId: auth.user.id,
    action: 'backup.run.create',
    resource: 'backup_run',
    resourceId: run.id,
    description: `Ran encrypted backup ${run.objectKey} (${run.sizeBytes} bytes).`,
    metadata: { tableCount: run.tableCount, sizeBytes: run.sizeBytes },
  })
  setResponseStatus(event, 201)
  return run
})
