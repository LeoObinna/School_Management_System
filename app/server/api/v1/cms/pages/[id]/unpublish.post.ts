/** POST /api/v1/cms/pages/:id/unpublish — return the page to draft. */
import { defineEventHandler, getRouterParam } from 'h3'
import { requirePermission } from '~/server/utils/auth/rbac'
import { parseInput } from '~/server/utils/validation'
import { cmsPageIdParamSchema } from '~/shared/schemas'
import { unpublishCmsPage } from '~/server/services/cms'
import { writeAudit } from '~/server/utils/audit'

export default defineEventHandler(async (event) => {
  const auth = requirePermission(event, 'cms.publish')
  const { id } = parseInput(cmsPageIdParamSchema, {
    id: getRouterParam(event, 'id'),
  })
  const page = await unpublishCmsPage(id, { userId: auth.user.id })
  await writeAudit(event, {
    userId: auth.user.id,
    action: 'cms.page.unpublish',
    resource: 'cms_page',
    resourceId: page.id,
    description: `Unpublished CMS page "${page.title}".`,
  })
  return page
})
