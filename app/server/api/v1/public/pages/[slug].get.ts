/**
 * GET /api/v1/public/pages/:slug — one PUBLISHED CMS page.
 *
 * Unauthenticated; edge-cacheable. Draft, scheduled, archived and
 * future-dated pages answer the same generic 404 as an unknown slug, so
 * unpublished content cannot be enumerated.
 */
import { defineEventHandler, getRouterParam } from 'h3'
import { parseInput } from '~/server/utils/validation'
import { cmsPageSlugParamSchema } from '~/shared/schemas'
import { getPublicCmsPage } from '~/server/services/cms'
import { setPublicCacheHeaders } from '~/server/utils/cache'

export default defineEventHandler(async (event) => {
  const { slug } = parseInput(cmsPageSlugParamSchema, {
    slug: getRouterParam(event, 'slug'),
  })
  setPublicCacheHeaders(event, 300)
  return await getPublicCmsPage(slug)
})
