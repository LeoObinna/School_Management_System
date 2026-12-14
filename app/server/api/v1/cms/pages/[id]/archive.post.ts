/** POST /api/v1/cms/pages/:id/archive — retire the page from the site. */
import { defineEventHandler, getRouterParam } from 'h3'
import { requirePermission } from '~/server/utils/auth/rbac'
import { parseInput } from '~/server/utils/validation'
import { cmsPageIdParamSchema } from '~/shared/schemas'
import { archiveCmsPage } from '~/server/services/cms'
import { writeAudit } from '~/server/utils/audit'

export default defineEventHandler(async (event) => {
  const auth = requirePermission(event, 'cms.publish')
  const { id } = parseInput(cmsPageIdParamSchema, {
    id: getRouterParam(event, 'id'),
  })
  const page = await archiveCmsPage(id, { userId: auth.user.id })
  await writeAudit(event, {
    userId: auth.user.id,
    action: 'cms.page.archive',
    resource: 'cms_page',
    resourceId: page.id,
    description: `Archived CMS page "${page.title}".`,
  })
  return page
})
