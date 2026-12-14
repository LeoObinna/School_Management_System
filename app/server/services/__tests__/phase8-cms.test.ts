/**
 * Phase 8 gate — website CMS.
 *
 * Covers the two contracts the public site depends on:
 *   1. the publication gate (published-only, no future/archived leakage),
 *      including the service-level JS double-gate over the SQL filter;
 *   2. the slug/status policy and the immutable version ledger.
 *
 * The DB layer is mocked with the same chainable thenable used by
 * `public-content.test.ts`: every builder method returns the chain and
 * awaiting it resolves the next entry from a FIFO queue.
 */
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { beforeEach, describe, expect, it, vi } from 'vitest'

let resultQueue: unknown[][] = []

vi.mock('../../utils/db', () => {
  const chainable = () => {
    const resolveNext = () => Promise.resolve(resultQueue.shift() ?? [])
    const chain: Record<string, unknown> = {}
    for (const method of [
      'from',
      'where',
      'orderBy',
      'limit',
      'offset',
      'innerJoin',
      'leftJoin',
      'groupBy',
      'returning',
    ]) {
      chain[method] = () => chain
    }
    const promise = resolveNext()
    chain.then = promise.then.bind(promise)
    chain.catch = promise.catch.bind(promise)
    chain.finally = promise.finally.bind(promise)
    return chain
  }
  return {
    db: { select: vi.fn().mockImplementation(() => chainable()) },
    databaseFor: () => ({
      select: vi.fn().mockImplementation(() => chainable()),
    }),
  }
})

import {
  canTransition,
  CMS_PAGE_STATUSES,
  CMS_SLUG_MAX_LENGTH,
  isPubliclyVisible,
  isValidSlug,
  nextVersion,
  normalizeSlug,
  slugFromTitle,
} from '../cms-policy'
import {
  CMS_PAGE_STATUS_VALUES,
  CMS_SLUG_LIMIT,
} from '../../../shared/schemas/cms'
import { getPublicCmsNav, getPublicCmsPage } from '../cms'

const NOW = '2026-06-01T12:00:00.000Z'

const publishedPage = {
  id: '11111111-1111-4111-8111-111111111111',
  slug: 'about',
  title: 'About us',
  summary: 'Our story',
  body: 'Founded in 2005.\n\nNot to Equal, But to Excel.',
  seoTitle: null,
  seoDescription: 'About Victorious Children School.',
  status: 'published',
  publishedAt: '2026-01-01T00:00:00.000Z',
  scheduledFor: null,
  version: 3,
  showInNav: true,
  navLabel: null,
  sortOrder: 1,
  createdById: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
  updatedById: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
  publishedById: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
  createdAt: '2025-12-01T00:00:00.000Z',
  updatedAt: '2026-01-01T00:00:00.000Z',
}

beforeEach(() => {
  resultQueue = []
})

// ---------------------------------------------------------------------------
// Publication gate
// ---------------------------------------------------------------------------

describe('isPubliclyVisible', () => {
  it('accepts only published pages whose publication instant has arrived', () => {
    expect(
      isPubliclyVisible(
        { status: 'published', publishedAt: '2026-01-01T00:00:00.000Z' },
        NOW,
      ),
    ).toBe(true)
    expect(
      isPubliclyVisible(
        { status: 'published', publishedAt: NOW },
        NOW,
      ),
    ).toBe(true)
  })

  it('rejects draft, scheduled and archived pages', () => {
    for (const status of ['draft', 'scheduled', 'archived']) {
      expect(
        isPubliclyVisible(
          { status, publishedAt: '2026-01-01T00:00:00.000Z' },
          NOW,
        ),
      ).toBe(false)
    }
  })

  it('rejects a published page with a future or missing timestamp', () => {
    expect(
      isPubliclyVisible(
        { status: 'published', publishedAt: '2027-01-01T00:00:00.000Z' },
        NOW,
      ),
    ).toBe(false)
    expect(isPubliclyVisible({ status: 'published', publishedAt: null }, NOW)).toBe(
      false,
    )
  })
})

describe('public CMS page service', () => {
  it('returns display fields only for a published page', async () => {
    resultQueue = [[publishedPage]]
    const page = await getPublicCmsPage('about', NOW)
    expect(page).toEqual({
      slug: 'about',
      title: 'About us',
      summary: 'Our story',
      body: 'Founded in 2005.\n\nNot to Equal, But to Excel.',
      seoTitle: null,
      seoDescription: 'About Victorious Children School.',
      publishedAt: '2026-01-01T00:00:00.000Z',
      updatedAt: '2026-01-01T00:00:00.000Z',
    })
    // Workflow state, author ids and the ledger never reach the payload.
    expect(page).not.toHaveProperty('status')
    expect(page).not.toHaveProperty('version')
    expect(page).not.toHaveProperty('createdById')
    expect(page).not.toHaveProperty('showInNav')
  })

  it('404s draft, scheduled, archived, future and unknown slugs identically', async () => {
    const variants: Array<Record<string, unknown>> = [
      { ...publishedPage, status: 'draft' },
      { ...publishedPage, status: 'scheduled', scheduledFor: '2026-07-01T00:00:00.000Z' },
      { ...publishedPage, status: 'archived' },
      { ...publishedPage, publishedAt: '2027-01-01T00:00:00.000Z' },
      { ...publishedPage, publishedAt: null },
    ]
    for (const row of variants) {
      resultQueue = [[row]]
      await expect(getPublicCmsPage('about', NOW)).rejects.toMatchObject({
        statusCode: 404,
      })
    }

    resultQueue = [[]]
    await expect(getPublicCmsPage('missing', NOW)).rejects.toMatchObject({
      statusCode: 404,
    })
  })

  it('applies the JS gate even when the SQL filter returns a draft row', async () => {
    // Defence in depth: the query should never return drafts, but a future
    // query edit must not silently widen the public surface.
    resultQueue = [[{ ...publishedPage, status: 'draft' }]]
    await expect(getPublicCmsPage('about', NOW)).rejects.toMatchObject({
      statusCode: 404,
    })
  })
})

describe('public CMS navigation', () => {
  it('lists published, nav-enabled pages with the label fallback', async () => {
    resultQueue = [
      [
        {
          slug: 'about',
          title: 'About us',
          navLabel: null,
          sortOrder: 1,
          status: 'published',
          publishedAt: '2026-01-01T00:00:00.000Z',
        },
        {
          slug: 'policies',
          title: 'School policies',
          navLabel: 'Policies',
          sortOrder: 2,
          status: 'published',
          publishedAt: '2026-02-01T00:00:00.000Z',
        },
        {
          slug: 'staff-handbook',
          title: 'Staff handbook',
          navLabel: null,
          sortOrder: 3,
          status: 'draft',
          publishedAt: null,
        },
      ],
    ]
    const nav = await getPublicCmsNav(NOW)
    expect(nav).toEqual([
      { slug: 'about', label: 'About us', sortOrder: 1 },
      { slug: 'policies', label: 'Policies', sortOrder: 2 },
    ])
    expect(nav[0]).not.toHaveProperty('status')
  })
})

// ---------------------------------------------------------------------------
// Slug + status policy
// ---------------------------------------------------------------------------

describe('CMS slug policy', () => {
  it('keeps the schema and policy constants in sync', () => {
    expect([...CMS_PAGE_STATUSES]).toEqual([...CMS_PAGE_STATUS_VALUES])
    expect(CMS_SLUG_MAX_LENGTH).toBe(CMS_SLUG_LIMIT)
  })

  it('normalises free text into a URL slug', () => {
    expect(normalizeSlug('  About   Us! ')).toBe('about-us')
    expect(normalizeSlug('Admissions & Fees')).toBe('admissions-fees')
    expect(slugFromTitle('Our History')).toBe('our-history')
  })

  it('rejects empty, over-long and unsafe slugs', () => {
    expect(isValidSlug('about')).toBe(true)
    expect(isValidSlug('about-us-2')).toBe(true)
    expect(isValidSlug('')).toBe(false)
    expect(isValidSlug('About')).toBe(false)
    expect(isValidSlug('about us')).toBe(false)
    expect(isValidSlug('-about-')).toBe(false)
    expect(isValidSlug('about--us')).toBe(false)
    expect(isValidSlug('a'.repeat(121))).toBe(false)
  })

  it('truncates without leaving a trailing hyphen', () => {
    const slug = normalizeSlug(`${'a'.repeat(119)} b`)
    expect(slug.length).toBeLessThanOrEqual(120)
    expect(slug.endsWith('-')).toBe(false)
    expect(isValidSlug(slug)).toBe(true)
  })
})

describe('CMS status machine', () => {
  it('allows the intended lifecycle transitions', () => {
    expect(canTransition('draft', 'published')).toBe(true)
    expect(canTransition('draft', 'scheduled')).toBe(true)
    expect(canTransition('scheduled', 'published')).toBe(true)
    expect(canTransition('scheduled', 'draft')).toBe(true)
    expect(canTransition('published', 'draft')).toBe(true)
    expect(canTransition('published', 'archived')).toBe(true)
    expect(canTransition('archived', 'draft')).toBe(true)
  })

  it('requires an archived page to be restored to draft before publishing', () => {
    expect(canTransition('archived', 'published')).toBe(false)
    expect(canTransition('archived', 'scheduled')).toBe(false)
    expect(canTransition('draft', 'draft')).toBe(false)
  })

  it('numbers versions consecutively', () => {
    expect(nextVersion(1)).toBe(2)
    expect(nextVersion(7)).toBe(8)
    expect(nextVersion(0)).toBe(1)
    expect(nextVersion(-3)).toBe(1)
  })
})

// ---------------------------------------------------------------------------
// Immutable version ledger
// ---------------------------------------------------------------------------

describe('cms page versions are immutable', () => {
  const migration = readFileSync(
    resolve(process.cwd(), 'database/migrations/0023_phase8_cms.sql'),
    'utf8',
  )

  it('installs triggers that reject UPDATE and standalone DELETE', () => {
    expect(migration).toContain('cms_page_versions_no_update')
    expect(migration).toContain('cms_page_versions_no_delete')
    expect(migration).toMatch(
      /BEFORE UPDATE ON `cms_page_versions`[\s\S]*RAISE\(ABORT/,
    )
    expect(migration).toMatch(
      /BEFORE DELETE ON `cms_page_versions`[\s\S]*WHEN EXISTS/,
    )
  })

  it('enforces one snapshot per (page, version)', () => {
    expect(migration).toContain(
      'CREATE UNIQUE INDEX `cms_page_versions_page_version_idx`',
    )
  })

  it('enforces a globally unique slug', () => {
    expect(migration).toContain('CREATE UNIQUE INDEX `cms_pages_slug_idx`')
  })

  it('constrains the status column to the four CMS states', () => {
    expect(migration).toContain(
      "CHECK (`status` IN ('draft', 'scheduled', 'published', 'archived'))",
    )
  })
})
