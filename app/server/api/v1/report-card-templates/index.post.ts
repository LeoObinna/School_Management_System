/**
 * POST /api/v1/report-card-templates
 * Creates the next version of a template name (never overwrites history).
 */
import { defineEventHandler, readBody, setResponseStatus } from 'h3'
import { requirePermission } from '~/server/utils/auth/rbac'
import { parseBody } from '~/server/utils/validation'
import { reportCardTemplateCreateSchema } from '~/shared/schemas'
import { createReportCardTemplate } from '~/server/services/school-setup'
import { writeAudit } from '~/server/utils/audit'

export default defineEventHandler(async (event) => {
  const auth = requirePermission(event, 'report_card_templates.manage')
  const data = parseBody(reportCardTemplateCreateSchema, await readBody(event))
  const template = await createReportCardTemplate(data, auth.user.id)
  await writeAudit(event, {
    userId: auth.user.id,
    action: 'report_card_template.create',
    resource: 'report_card_template',
    resourceId: template.id,
    description: `Created report card template ${template.name} v${template.version}.`,
  })
  setResponseStatus(event, 201)
  return template
})
