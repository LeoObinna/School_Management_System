/** POST /api/v1/cms/pages — create a draft CMS page (staff). */
import { defineEventHandler, readBody, setResponseStatus } from 'h3'
import { requirePermission } from '~/server/utils/auth/rbac'
import { parseBody } from '~/server/utils/validation'
import { cmsPageCreateSchema } from '~/shared/schemas'
import { createCmsPage } from '~/server/services/cms'
import { writeAudit } from '~/server/utils/audit'

export default defineEventHandler(async (event) => {
  const auth = requirePermission(event, 'cms.manage')
  const data = parseBody(cmsPageCreateSchema, await readBody(event))
  const page = await createCmsPage(data, { userId: auth.user.id })
  await writeAudit(event, {
    userId: auth.user.id,
    action: 'cms.page.create',
    resource: 'cms_page',
    resourceId: page.id,
    description: `Created CMS page "${page.title}" (/pages/${page.slug}).`,
  })
  setResponseStatus(event, 201)
  return page
})
