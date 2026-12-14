/**
 * GET /api/v1/public/pages — published CMS pages that opt into the
 * public navigation. Unauthenticated; edge-cacheable.
 */
import { defineEventHandler } from 'h3'
import { getPublicCmsNav } from '~/server/services/cms'
import { setPublicCacheHeaders } from '~/server/utils/cache'

export default defineEventHandler(async (event) => {
  setPublicCacheHeaders(event, 300)
  return { data: await getPublicCmsNav() }
})
