/** GET /api/v1/cms/pages/:id/versions — immutable version history. */
import { defineEventHandler, getRouterParam } from 'h3'
import { requirePermission } from '~/server/utils/auth/rbac'
import { parseInput } from '~/server/utils/validation'
import { cmsPageIdParamSchema } from '~/shared/schemas'
import { listCmsPageVersions } from '~/server/services/cms'

export default defineEventHandler(async (event) => {
  requirePermission(event, 'cms.view')
  const { id } = parseInput(cmsPageIdParamSchema, {
    id: getRouterParam(event, 'id'),
  })
  return { data: await listCmsPageVersions(id) }
})
