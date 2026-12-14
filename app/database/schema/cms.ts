/**
 * Website CMS (Phase 8) — versioned, editor-managed public pages.
 *
 * The public site keeps its portal-fed sections (news, events, gallery,
 * admissions, contact). `cms_pages` adds the remaining marketing pages
 * (about, policies, admissions information, …) without a redeploy.
 *
 * Versioning model: `cms_pages` holds the current, editable draft of a
 * page and `cms_page_versions` is an append-only snapshot ledger. Every
 * content change appends a new snapshot (version N = the current
 * content), and `cms_pages.version` points at it. Restoring an older
 * version copies its content forward as a NEW version — history is never
 * rewritten, which the migration enforces with triggers.
 *
 * `slug` is globally unique and URL-safe; the public lookup is
 * published-only, so draft/scheduled/archived pages are indistinguishable
 * from unknown slugs (generic 404).
 */
import {
  sqliteTable,
  text,
  integer,
  index,
  uniqueIndex,
} from 'drizzle-orm/sqlite-core'
import { users } from './core'
import { cmsPageStatusEnum } from './enums'

export const cmsPages = sqliteTable(
  'cms_pages',
  {
    id: text('id')
      .primaryKey()
      .$defaultFn(() => crypto.randomUUID()),
    /** URL segment, e.g. `about` → /pages/about. Lower-case, hyphenated. */
    slug: text('slug').notNull(),
    title: text('title').notNull(),
    summary: text('summary'),
    /** Plain text / Markdown source; never rendered as raw HTML. */
    body: text('body').notNull(),
    seoTitle: text('seo_title'),
    seoDescription: text('seo_description'),
    status: cmsPageStatusEnum('status').default('draft').notNull(),
    /** Set when the page went live; cleared on unpublish/archive. */
    publishedAt: text('published_at'),
    /** When a `scheduled` page becomes public (cron promotes it). */
    scheduledFor: text('scheduled_for'),
    /** Current content version; every change increments it. */
    version: integer('version').default(1).notNull(),
    /** Whether the public site header links to this page. */
    showInNav: integer('show_in_nav', { mode: 'boolean' })
      .default(false)
      .notNull(),
    navLabel: text('nav_label'),
    sortOrder: integer('sort_order').default(0).notNull(),
    createdById: text('created_by_id').references(() => users.id, {
      onDelete: 'set null',
    }),
    updatedById: text('updated_by_id').references(() => users.id, {
      onDelete: 'set null',
    }),
    publishedById: text('published_by_id').references(() => users.id, {
      onDelete: 'set null',
    }),
    createdAt: text('created_at')
      .$defaultFn(() => new Date().toISOString())
      .notNull(),
    updatedAt: text('updated_at')
      .$defaultFn(() => new Date().toISOString())
      .notNull(),
  },
  (t) => ({
    slugIdx: uniqueIndex('cms_pages_slug_idx').on(t.slug),
    statusIdx: index('cms_pages_status_idx').on(t.status),
    navIdx: index('cms_pages_nav_idx').on(t.showInNav, t.sortOrder),
  }),
)

/**
 * Append-only content snapshots. The migration installs triggers that
 * reject UPDATE and refuse a standalone DELETE while the parent page
 * still exists, so the history cannot be quietly rewritten.
 */
export const cmsPageVersions = sqliteTable(
  'cms_page_versions',
  {
    id: text('id')
      .primaryKey()
      .$defaultFn(() => crypto.randomUUID()),
    pageId: text('page_id')
      .notNull()
      .references(() => cmsPages.id, { onDelete: 'cascade' }),
    version: integer('version').notNull(),
    title: text('title').notNull(),
    summary: text('summary'),
    body: text('body').notNull(),
    seoTitle: text('seo_title'),
    seoDescription: text('seo_description'),
    /** Status at snapshot time, for an honest audit trail. */
    status: cmsPageStatusEnum('status').default('draft').notNull(),
    createdById: text('created_by_id').references(() => users.id, {
      onDelete: 'set null',
    }),
    createdAt: text('created_at')
      .$defaultFn(() => new Date().toISOString())
      .notNull(),
  },
  (t) => ({
    pageVersionIdx: uniqueIndex('cms_page_versions_page_version_idx').on(
      t.pageId,
      t.version,
    ),
  }),
)
