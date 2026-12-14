/**
 * POST /api/v1/cms/pages/:id/versions/:version/restore
 *
 * Copies an older snapshot forward as a NEW draft version; the page must
 * be re-published deliberately.
 */
import { defineEventHandler, getRouterParam } from 'h3'
import { requirePermission } from '~/server/utils/auth/rbac'
import { parseInput } from '~/server/utils/validation'
import { cmsPageRestoreSchema } from '~/shared/schemas'
import { restoreCmsPageVersion } from '~/server/services/cms'
import { writeAudit } from '~/server/utils/audit'

export default defineEventHandler(async (event) => {
  const auth = requirePermission(event, 'cms.manage')
  const { id, version } = parseInput(cmsPageRestoreSchema, {
    id: getRouterParam(event, 'id'),
    version: getRouterParam(event, 'version'),
  })
  const page = await restoreCmsPageVersion(id, version, {
    userId: auth.user.id,
  })
  await writeAudit(event, {
    userId: auth.user.id,
    action: 'cms.page.restore',
    resource: 'cms_page',
    resourceId: page.id,
    description: `Restored CMS page "${page.title}" from version ${version} (now v${page.version}, draft).`,
  })
  return page
})
