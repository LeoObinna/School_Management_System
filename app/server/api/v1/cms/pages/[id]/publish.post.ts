/** POST /api/v1/cms/pages/:id/publish — publish the page now. */
import { defineEventHandler, getRouterParam } from 'h3'
import { requirePermission } from '~/server/utils/auth/rbac'
import { parseInput } from '~/server/utils/validation'
import { cmsPageIdParamSchema } from '~/shared/schemas'
import { publishCmsPage } from '~/server/services/cms'
import { writeAudit } from '~/server/utils/audit'

export default defineEventHandler(async (event) => {
  const auth = requirePermission(event, 'cms.publish')
  const { id } = parseInput(cmsPageIdParamSchema, {
    id: getRouterParam(event, 'id'),
  })
  const page = await publishCmsPage(id, { userId: auth.user.id })
  await writeAudit(event, {
    userId: auth.user.id,
    action: 'cms.page.publish',
    resource: 'cms_page',
    resourceId: page.id,
    description: `Published CMS page "${page.title}" (/pages/${page.slug}).`,
  })
  return page
})
