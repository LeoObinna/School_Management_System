/** POST /api/v1/cms/pages/:id/schedule — schedule a future publication. */
import { defineEventHandler, getRouterParam, readBody } from 'h3'
import { requirePermission } from '~/server/utils/auth/rbac'
import { parseBody, parseInput } from '~/server/utils/validation'
import { cmsPageIdParamSchema, cmsPageScheduleSchema } from '~/shared/schemas'
import { scheduleCmsPage } from '~/server/services/cms'
import { writeAudit } from '~/server/utils/audit'

export default defineEventHandler(async (event) => {
  const auth = requirePermission(event, 'cms.publish')
  const { id } = parseInput(cmsPageIdParamSchema, {
    id: getRouterParam(event, 'id'),
  })
  const data = parseBody(cmsPageScheduleSchema, await readBody(event))
  const page = await scheduleCmsPage(id, data, { userId: auth.user.id })
  await writeAudit(event, {
    userId: auth.user.id,
    action: 'cms.page.schedule',
    resource: 'cms_page',
    resourceId: page.id,
    description: `Scheduled CMS page "${page.title}" for ${page.scheduledFor}.`,
  })
  return page
})
