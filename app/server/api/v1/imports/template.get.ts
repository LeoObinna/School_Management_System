/**
 * GET /api/v1/imports/template?format=xlsx|csv — the pupil records
 * spreadsheet with its columns and two example rows (a brother and
 * sister sharing their parents).
 */
import { defineEventHandler } from 'h3'
import { requirePermission } from '~/server/utils/auth/rbac'
import { parseFormat, sendCsv, sendWorkbook } from '~/server/utils/exports'
import {
  PUPIL_IMPORT_TEMPLATE_EXAMPLE,
  PUPIL_IMPORT_TEMPLATE_HEADERS,
} from '~/server/utils/imports/pupil-import'

export default defineEventHandler(async (event) => {
  requirePermission(event, 'imports.manage')
  const headers = [...PUPIL_IMPORT_TEMPLATE_HEADERS]
  const rows = PUPIL_IMPORT_TEMPLATE_EXAMPLE.map((row) => [...row])
  if (parseFormat(event) === 'csv') {
    return sendCsv(event, 'pupil-records-template.csv', headers, rows)
  }
  return sendWorkbook(event, 'pupil-records-template.xlsx', headers, rows)
})
