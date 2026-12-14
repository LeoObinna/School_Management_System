/** DELETE /api/v1/cms/pages/:id — deletes a DRAFT page and its history. */
import { defineEventHandler, getRouterParam } from 'h3'
import { requirePermission } from '~/server/utils/auth/rbac'
import { parseInput } from '~/server/utils/validation'
import { cmsPageIdParamSchema } from '~/shared/schemas'
import { deleteCmsPage, getCmsPage } from '~/server/services/cms'
import { writeAudit } from '~/server/utils/audit'

export default defineEventHandler(async (event) => {
  const auth = requirePermission(event, 'cms.manage')
  const { id } = parseInput(cmsPageIdParamSchema, {
    id: getRouterParam(event, 'id'),
  })
  const page = await getCmsPage(id)
  await deleteCmsPage(id)
  await writeAudit(event, {
    userId: auth.user.id,
    action: 'cms.page.delete',
    resource: 'cms_page',
    resourceId: id,
    description: `Deleted draft CMS page "${page.title}" (/pages/${page.slug}).`,
  })
  return { deleted: true as const }
})
