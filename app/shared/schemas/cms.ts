/**
 * Website CMS schemas (Phase 8).
 *
 * Staff payloads carry the full editable record; public payloads are
 * deliberately narrow (display fields + SEO only — never status, author
 * ids or the version ledger).
 */
import { z } from 'zod'
import { paginationQuerySchema, uuidSchema } from './common'

/**
 * Status values duplicated from the CMS policy module so this
 * client-reachable schema module has no cross-module value import (a
 * relative import here breaks the Nitro server-chunk bundling). The
 * Phase 8 gate test asserts the two lists stay identical.
 */
export const CMS_PAGE_STATUS_VALUES = [
  'draft',
  'scheduled',
  'published',
  'archived',
] as const

/** Longest accepted slug; kept in sync with the policy module. */
export const CMS_SLUG_LIMIT = 120

export const cmsPageStatusSchema = z.enum(CMS_PAGE_STATUS_VALUES)
export type CmsPageStatusValue = z.infer<typeof cmsPageStatusSchema>

/**
 * Slug: optional on create (derived from the title when omitted), always
 * normalised server-side. Rejects anything the route could not serve.
 */
export const cmsSlugSchema = z
  .string()
  .trim()
  .min(1)
  .max(CMS_SLUG_LIMIT)
  .regex(
    /^[a-z0-9]+(?:-[a-z0-9]+)*$/,
    'Use lower-case letters, numbers and single hyphens.',
  )

export const cmsPageCreateSchema = z.object({
  slug: cmsSlugSchema.optional(),
  title: z.string().trim().min(1).max(255),
  summary: z.string().trim().max(500).nullable().optional(),
  body: z.string().trim().min(1).max(50_000),
  seoTitle: z.string().trim().max(255).nullable().optional(),
  seoDescription: z.string().trim().max(500).nullable().optional(),
  showInNav: z.boolean().optional(),
  navLabel: z.string().trim().max(100).nullable().optional(),
  sortOrder: z.coerce.number().int().min(0).max(9999).optional(),
})
export type CmsPageCreate = z.infer<typeof cmsPageCreateSchema>

export const cmsPageUpdateSchema = z
  .object({
    slug: cmsSlugSchema.optional(),
    title: z.string().trim().min(1).max(255).optional(),
    summary: z.string().trim().max(500).nullable().optional(),
    body: z.string().trim().min(1).max(50_000).optional(),
    seoTitle: z.string().trim().max(255).nullable().optional(),
    seoDescription: z.string().trim().max(500).nullable().optional(),
    showInNav: z.boolean().optional(),
    navLabel: z.string().trim().max(100).nullable().optional(),
    sortOrder: z.coerce.number().int().min(0).max(9999).optional(),
  })
  .refine((obj) => Object.keys(obj).length > 0, {
    message: 'At least one field is required',
  })
export type CmsPageUpdate = z.infer<typeof cmsPageUpdateSchema>

export const cmsPageListQuerySchema = paginationQuerySchema.extend({
  status: cmsPageStatusSchema.optional(),
  showInNav: z
    .enum(['true', 'false'])
    .transform((value) => value === 'true')
    .optional(),
})
export type CmsPageListQuery = z.infer<typeof cmsPageListQuerySchema>

/** Publish immediately (no body) or schedule for a future instant. */
export const cmsPageScheduleSchema = z.object({
  scheduledFor: z.string().datetime(),
})
export type CmsPageSchedule = z.infer<typeof cmsPageScheduleSchema>

/** Restore request: copies an older snapshot forward as a new version. */
export const cmsPageRestoreSchema = z.object({
  id: uuidSchema,
  version: z.coerce.number().int().min(1),
})
export type CmsPageRestore = z.infer<typeof cmsPageRestoreSchema>

export const cmsPageIdParamSchema = z.object({ id: uuidSchema })

/** Public route param: the slug is validated before any DB lookup. */
export const cmsPageSlugParamSchema = z.object({ slug: cmsSlugSchema })

// ---------------------------------------------------------------------------
// Public payloads
// ---------------------------------------------------------------------------

/**
 * GET /api/v1/public/pages/:slug — one published page. `body` is plain
 * text/Markdown source rendered by the page (never raw HTML).
 */
export const publicCmsPageSchema = z.object({
  slug: z.string(),
  title: z.string(),
  summary: z.string().nullable(),
  body: z.string(),
  seoTitle: z.string().nullable(),
  seoDescription: z.string().nullable(),
  publishedAt: z.string().nullable(),
  updatedAt: z.string(),
})
export type PublicCmsPage = z.infer<typeof publicCmsPageSchema>

/** One published page that opts into the public navigation. */
export const publicCmsNavItemSchema = z.object({
  slug: z.string(),
  label: z.string(),
  sortOrder: z.number().int(),
})
export const publicCmsNavListSchema = z.object({
  data: z.array(publicCmsNavItemSchema),
})
export type PublicCmsNavItem = z.infer<typeof publicCmsNavItemSchema>
