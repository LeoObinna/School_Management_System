/**
 * PUT /api/v1/report-card-templates/:id
 * Editing an active template's config creates a new version.
 */
import { defineEventHandler, getRouterParam, readBody } from 'h3'
import { requirePermission } from '~/server/utils/auth/rbac'
import { parseBody, parseInput } from '~/server/utils/validation'
import { idParamSchema, reportCardTemplateUpdateSchema } from '~/shared/schemas'
import { updateReportCardTemplate } from '~/server/services/school-setup'
import { writeAudit } from '~/server/utils/audit'

export default defineEventHandler(async (event) => {
  const auth = requirePermission(event, 'report_card_templates.manage')
  const { id } = parseInput(idParamSchema, { id: getRouterParam(event, 'id') })
  const data = parseBody(
    reportCardTemplateUpdateSchema,
    await readBody(event),
  )
  const template = await updateReportCardTemplate(id, data, auth.user.id)
  await writeAudit(event, {
    userId: auth.user.id,
    action: 'report_card_template.update',
    resource: 'report_card_template',
    resourceId: template.id,
    description: `Updated report card template ${template.name} v${template.version}.`,
  })
  return template
})
