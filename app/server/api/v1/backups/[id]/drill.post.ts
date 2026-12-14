/**
 * POST /api/v1/backups/:id/drill — restore drill.
 *
 * Reads the stored object, decrypts it, verifies both checksums and
 * compares per-table row counts. The response is the restore evidence
 * required by the Phase 9 gate.
 */
import { defineEventHandler, getRouterParam } from 'h3'
import { requirePermission } from '~/server/utils/auth/rbac'
import { parseInput } from '~/server/utils/validation'
import { backupIdParamSchema } from '~/shared/schemas'
import { backupDepsFromEvent, runBackupDrill } from '~/server/services/backup'
import { writeAudit } from '~/server/utils/audit'

export default defineEventHandler(async (event) => {
  const auth = requirePermission(event, 'backup.manage')
  const { id } = parseInput(backupIdParamSchema, {
    id: getRouterParam(event, 'id'),
  })
  const evidence = await runBackupDrill(backupDepsFromEvent(event), id)
  await writeAudit(event, {
    userId: auth.user.id,
    action: 'backup.run.drill',
    resource: 'backup_run',
    resourceId: id,
    description: `Restore drill verified ${evidence.tables.length} tables.`,
    metadata: { sizeBytes: evidence.sizeBytes },
  })
  return evidence
})
