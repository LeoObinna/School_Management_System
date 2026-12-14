/** PUT /api/v1/cms/pages/:id — edit content, appending a new version. */
import { defineEventHandler, getRouterParam, readBody } from 'h3'
import { requirePermission } from '~/server/utils/auth/rbac'
import { parseBody, parseInput } from '~/server/utils/validation'
import { cmsPageIdParamSchema, cmsPageUpdateSchema } from '~/shared/schemas'
import { updateCmsPage } from '~/server/services/cms'
import { writeAudit } from '~/server/utils/audit'

export default defineEventHandler(async (event) => {
  const auth = requirePermission(event, 'cms.manage')
  const { id } = parseInput(cmsPageIdParamSchema, {
    id: getRouterParam(event, 'id'),
  })
  const data = parseBody(cmsPageUpdateSchema, await readBody(event))
  const page = await updateCmsPage(id, data, { userId: auth.user.id })
  await writeAudit(event, {
    userId: auth.user.id,
    action: 'cms.page.update',
    resource: 'cms_page',
    resourceId: page.id,
    description: `Updated CMS page "${page.title}" to version ${page.version}.`,
  })
  return page
})
