/** GET /api/v1/cms/pages — CMS page list (staff). */
import { defineEventHandler, getQuery } from 'h3'
import { requirePermission } from '~/server/utils/auth/rbac'
import { parseQueryData } from '~/server/utils/validation'
import { cmsPageListQuerySchema } from '~/shared/schemas'
import { listCmsPages } from '~/server/services/cms'

export default defineEventHandler(async (event) => {
  requirePermission(event, 'cms.view')
  const query = parseQueryData(cmsPageListQuerySchema, getQuery(event))
  return listCmsPages(query)
})
