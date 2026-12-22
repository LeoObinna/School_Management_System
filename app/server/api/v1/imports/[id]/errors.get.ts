/** GET /api/v1/imports/:id/errors — downloadable error report. */
import { defineEventHandler, getRouterParam } from 'h3'
import { requirePermission } from '~/server/utils/auth/rbac'
import { parseInput } from '~/server/utils/validation'
import { importJobIdParamSchema } from '~/shared/schemas'
import { getImportErrorReport } from '~/server/services/imports'
import {
  parseFormat,
  sendCsv,
  sendWorkbook,
  type ExportRow,
} from '~/server/utils/exports'

const HEADERS = [
  'Line',
  'Admission number',
  'First name',
  'Last name',
  'Errors',
]

export default defineEventHandler(async (event) => {
  requirePermission(event, 'imports.manage')
  const { id } = parseInput(importJobIdParamSchema, {
    id: getRouterParam(event, 'id'),
  })
  const format = parseFormat(event)
  const report = await getImportErrorReport(id)

  if (format === 'json') return report

  const rows: ExportRow[] = report.errors.map((row) => [
    row.rowNumber,
    row.raw.admission_number ?? '',
    row.raw.first_name ?? '',
    row.raw.last_name ?? row.raw.surname ?? '',
    row.errors.join('; '),
  ])

  if (format === 'csv') {
    return sendCsv(event, `import-errors-${id}.csv`, HEADERS, rows)
  }
  return sendWorkbook(event, `import-errors-${id}.xlsx`, HEADERS, rows)
})
