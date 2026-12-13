/**
 * GET /api/v1/report-card-templates
 * Active templates by default; `?includeInactive=true` for the full history.
 */
import { defineEventHandler, getQuery } from 'h3'
import { requirePermission } from '~/server/utils/auth/rbac'
import { parseQueryData } from '~/server/utils/validation'
import { reportCardTemplateListQuerySchema } from '~/shared/schemas'
import { listReportCardTemplates } from '~/server/services/school-setup'

export default defineEventHandler(async (event) => {
  requirePermission(event, 'report_card_templates.view')
  const query = parseQueryData(
    reportCardTemplateListQuerySchema,
    getQuery(event),
  )
  return listReportCardTemplates(query)
})
