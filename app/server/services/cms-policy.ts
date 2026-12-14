/**
 * Pure website-CMS policy (Phase 8).
 *
 * Lives beside the service (not in `shared/utils`) because the CMS service
 * is also bundled into Nuxt's SSR server chunk via the public-data
 * composable; a relative import from a Nuxt auto-imported `shared/utils`
 * module is rewritten to a path Nitro cannot resolve. This module has no
 * Drizzle/H3 imports, so the gate, slug rules and status machine stay
 * unit-testable.
 */

export const CMS_PAGE_STATUSES = [
  'draft',
  'scheduled',
  'published',
  'archived',
] as const
export type CmsPageLifecycle = (typeof CMS_PAGE_STATUSES)[number]

/** Longest accepted slug; comfortably below the SQLite index limits. */
export const CMS_SLUG_MAX_LENGTH = 120

const SLUG_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/

/**
 * Normalises free text into a URL slug: lower-case, non-alphanumerics
 * collapsed to single hyphens, no leading/trailing hyphen.
 */
export function normalizeSlug(raw: string): string {
  const collapsed = raw
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
  return collapsed.slice(0, CMS_SLUG_MAX_LENGTH).replace(/-+$/g, '')
}

/** True when the value is a URL-safe slug the routes will accept. */
export function isValidSlug(slug: string): boolean {
  return (
    slug.length > 0 &&
    slug.length <= CMS_SLUG_MAX_LENGTH &&
    SLUG_PATTERN.test(slug)
  )
}

/** Default slug for a page created from a title. */
export function slugFromTitle(title: string): string {
  return normalizeSlug(title)
}

/**
 * Published-only gate used by the public lookup.
 *
 * A page is publicly readable only when it is `published` AND its
 * `publishedAt` instant has arrived. `scheduled`, `draft` and `archived`
 * pages — and published pages with a future/missing timestamp — all fail
 * identically, so the route can answer one generic 404.
 */
export function isPubliclyVisible(
  page: { status: string; publishedAt: string | null },
  now: string = new Date().toISOString(),
): boolean {
  if (page.status !== 'published') return false
  if (!page.publishedAt) return false
  return page.publishedAt <= now
}

/** The status changes the service is willing to perform. */
const ALLOWED_TRANSITIONS: Record<CmsPageLifecycle, CmsPageLifecycle[]> = {
  draft: ['scheduled', 'published', 'archived'],
  scheduled: ['draft', 'published', 'archived'],
  published: ['draft', 'archived'],
  archived: ['draft'],
}

/**
 * Whether `from` may move to `to`. Publishing an archived page requires
 * restoring it to draft first, which keeps the audit trail honest.
 */
export function canTransition(
  from: CmsPageLifecycle,
  to: CmsPageLifecycle,
): boolean {
  return ALLOWED_TRANSITIONS[from].includes(to)
}

/** Next content version number; versions are consecutive from 1. */
export function nextVersion(current: number): number {
  return Number.isInteger(current) && current > 0 ? current + 1 : 1
}
