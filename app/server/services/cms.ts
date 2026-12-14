/**
 * Website CMS domain service (Phase 8).
 *
 * Public visibility model: only `published` pages with a `publishedAt`
 * instant that has arrived are readable. The SQL filter and the JS gate
 * in this module both enforce it, so a future query edit cannot silently
 * widen what the public site exposes. Public payloads carry display
 * fields and SEO only — never workflow state, author ids or the version
 * ledger.
 *
 * Versioning: every content or lifecycle change appends an immutable
 * snapshot and increments `cms_pages.version`. Restoring an older
 * snapshot copies its content forward as a NEW draft version; history is
 * never rewritten (the migration also blocks UPDATE/DELETE by trigger).
 */
import { and, asc, desc, eq, like, lte, ne, or, sql, type SQL } from 'drizzle-orm'
import { cmsPages, cmsPageVersions, users } from '../../database/schema'
import type {
  CmsPageCreate,
  CmsPageListQuery,
  CmsPageSchedule,
  CmsPageUpdate,
} from '../../shared/schemas'
import {
  publicCmsNavListSchema,
  publicCmsPageSchema,
} from '../../shared/schemas'
import type {
  CmsPageListItem,
  CmsPageStatus,
  CmsPageVersion,
  Paginated,
  PublicCmsNavItem,
  PublicCmsPage,
} from '../../shared/types'
import {
  canTransition,
  isPubliclyVisible,
  isValidSlug,
  nextVersion,
  normalizeSlug,
  slugFromTitle,
} from './cms-policy'
import {
  smsConflict,
  smsFieldError,
  smsNotFound,
} from '../utils/http-errors'
import { runBatch, type SmsDb } from '../utils/pagination'

async function db(): Promise<SmsDb> {
  return (await import('../utils/db')).db
}

export interface CmsActor {
  userId: string
}

type PageRow = typeof cmsPages.$inferSelect

// drizzle's and() is typed as SQL | undefined; collapse to SQL.
function all(conditions: Array<SQL | undefined>): SQL {
  return and(...conditions) ?? sql`true`
}

function meta(total: number, page: number, perPage: number) {
  return {
    currentPage: page,
    perPage,
    total,
    lastPage: Math.max(1, Math.ceil(total / perPage)),
  }
}

async function pageOrThrow(client: SmsDb, id: string): Promise<PageRow> {
  const [row] = await client
    .select()
    .from(cmsPages)
    .where(eq(cmsPages.id, id))
    .limit(1)
  if (!row) throw smsNotFound('Page not found.')
  return row
}

/** Rejects a slug already used by another page (unique index backs this). */
async function assertSlugFree(
  client: SmsDb,
  slug: string,
  excludeId?: string,
): Promise<void> {
  const filter = excludeId
    ? and(eq(cmsPages.slug, slug), ne(cmsPages.id, excludeId))
    : eq(cmsPages.slug, slug)
  const [row] = await client
    .select({ id: cmsPages.id })
    .from(cmsPages)
    .where(filter)
    .limit(1)
  if (row) throw smsConflict('A page with this slug already exists.')
}

function assertTransition(from: CmsPageStatus, to: CmsPageStatus): void {
  if (!canTransition(from, to)) {
    throw smsConflict(`A ${from} page cannot become ${to}.`)
  }
}

/** Immutable snapshot of the page's content at this version. */
function snapshotValues(page: PageRow, actorId: string | null, now: string) {
  return {
    pageId: page.id,
    version: page.version,
    title: page.title,
    summary: page.summary,
    body: page.body,
    seoTitle: page.seoTitle,
    seoDescription: page.seoDescription,
    status: page.status,
    createdById: actorId,
    createdAt: now,
  }
}

function toListItem(row: {
  page: PageRow
  updatedByName: string | null
}): CmsPageListItem {
  return {
    id: row.page.id,
    slug: row.page.slug,
    title: row.page.title,
    summary: row.page.summary,
    body: row.page.body,
    seoTitle: row.page.seoTitle,
    seoDescription: row.page.seoDescription,
    status: row.page.status,
    publishedAt: row.page.publishedAt,
    scheduledFor: row.page.scheduledFor,
    version: row.page.version,
    showInNav: row.page.showInNav,
    navLabel: row.page.navLabel,
    sortOrder: row.page.sortOrder,
    createdById: row.page.createdById,
    updatedById: row.page.updatedById,
    publishedById: row.page.publishedById,
    createdAt: row.page.createdAt,
    updatedAt: row.page.updatedAt,
    updatedByName: row.updatedByName,
  }
}

// ---------------------------------------------------------------------------
// Staff reads
// ---------------------------------------------------------------------------

export async function listCmsPages(
  query: CmsPageListQuery,
): Promise<Paginated<CmsPageListItem>> {
  const client = await db()
  const where: Array<SQL | undefined> = [
    query.status ? eq(cmsPages.status, query.status) : undefined,
    query.showInNav !== undefined
      ? eq(cmsPages.showInNav, query.showInNav)
      : undefined,
  ]
  if (query.search) {
    const pattern = `%${query.search.trim()}%`
    where.push(
      or(
        like(cmsPages.title, pattern),
        like(cmsPages.slug, pattern),
        like(cmsPages.summary, pattern),
      )!,
    )
  }
  const filter = all(where)

  const [countRow] = await client
    .select({ n: sql<number>`cast(count(*) as integer)` })
    .from(cmsPages)
    .where(filter)
  const total = Number(countRow?.n) || 0

  const rows = await client
    .select({ page: cmsPages, updatedByName: users.name })
    .from(cmsPages)
    .leftJoin(users, eq(cmsPages.updatedById, users.id))
    .where(filter)
    .orderBy(asc(cmsPages.sortOrder), desc(cmsPages.updatedAt))
    .limit(query.perPage)
    .offset((query.page - 1) * query.perPage)

  return {
    data: rows.map((r) => toListItem({ page: r.page, updatedByName: r.updatedByName ?? null })),
    meta: meta(total, query.page, query.perPage),
  }
}

export async function getCmsPage(id: string): Promise<CmsPageListItem> {
  const client = await db()
  const [row] = await client
    .select({ page: cmsPages, updatedByName: users.name })
    .from(cmsPages)
    .leftJoin(users, eq(cmsPages.updatedById, users.id))
    .where(eq(cmsPages.id, id))
    .limit(1)
  if (!row) throw smsNotFound('Page not found.')
  return toListItem({ page: row.page, updatedByName: row.updatedByName ?? null })
}

/** Full version history, newest first (staff only). */
export async function listCmsPageVersions(
  id: string,
): Promise<CmsPageVersion[]> {
  const client = await db()
  await pageOrThrow(client, id)
  const rows = await client
    .select({ version: cmsPageVersions, createdByName: users.name })
    .from(cmsPageVersions)
    .leftJoin(users, eq(cmsPageVersions.createdById, users.id))
    .where(eq(cmsPageVersions.pageId, id))
    .orderBy(desc(cmsPageVersions.version))

  return rows.map((r) => ({
    id: r.version.id,
    pageId: r.version.pageId,
    version: r.version.version,
    title: r.version.title,
    summary: r.version.summary,
    body: r.version.body,
    seoTitle: r.version.seoTitle,
    seoDescription: r.version.seoDescription,
    status: r.version.status,
    createdById: r.version.createdById,
    createdByName: r.createdByName ?? null,
    createdAt: r.version.createdAt,
  }))
}

// ---------------------------------------------------------------------------
// Staff writes
// ---------------------------------------------------------------------------

export async function createCmsPage(
  input: CmsPageCreate,
  actor: CmsActor,
): Promise<CmsPageListItem> {
  const client = await db()
  const slug = normalizeSlug(input.slug ?? slugFromTitle(input.title))
  if (!isValidSlug(slug)) {
    throw smsFieldError('slug', 'Enter a valid page address.')
  }
  await assertSlugFree(client, slug)

  const now = new Date().toISOString()
  const id = crypto.randomUUID()
  const page: PageRow = {
    id,
    slug,
    title: input.title,
    summary: input.summary ?? null,
    body: input.body,
    seoTitle: input.seoTitle ?? null,
    seoDescription: input.seoDescription ?? null,
    status: 'draft',
    publishedAt: null,
    scheduledFor: null,
    version: 1,
    showInNav: input.showInNav ?? false,
    navLabel: input.navLabel ?? null,
    sortOrder: input.sortOrder ?? 0,
    createdById: actor.userId,
    updatedById: actor.userId,
    publishedById: null,
    createdAt: now,
    updatedAt: now,
  }

  await runBatch(client, [
    client.insert(cmsPages).values(page),
    client.insert(cmsPageVersions).values(snapshotValues(page, actor.userId, now)),
  ])

  return getCmsPage(id)
}

/**
 * Updates editable fields and appends a snapshot. Lifecycle status is
 * NOT changeable here — publish/schedule/unpublish/archive have their own
 * operations so each transition stays auditable.
 */
export async function updateCmsPage(
  id: string,
  input: CmsPageUpdate,
  actor: CmsActor,
): Promise<CmsPageListItem> {
  const client = await db()
  const current = await pageOrThrow(client, id)

  const slug = input.slug !== undefined ? normalizeSlug(input.slug) : current.slug
  if (!isValidSlug(slug)) {
    throw smsFieldError('slug', 'Enter a valid page address.')
  }
  if (slug !== current.slug) await assertSlugFree(client, slug, id)

  const now = new Date().toISOString()
  const next: PageRow = {
    ...current,
    slug,
    title: input.title ?? current.title,
    summary: input.summary !== undefined ? input.summary : current.summary,
    body: input.body ?? current.body,
    seoTitle: input.seoTitle !== undefined ? input.seoTitle : current.seoTitle,
    seoDescription:
      input.seoDescription !== undefined
        ? input.seoDescription
        : current.seoDescription,
    showInNav: input.showInNav ?? current.showInNav,
    navLabel: input.navLabel !== undefined ? input.navLabel : current.navLabel,
    sortOrder: input.sortOrder ?? current.sortOrder,
    version: nextVersion(current.version),
    updatedById: actor.userId,
    updatedAt: now,
  }

  await runBatch(client, [
    client
      .update(cmsPages)
      .set({
        slug: next.slug,
        title: next.title,
        summary: next.summary,
        body: next.body,
        seoTitle: next.seoTitle,
        seoDescription: next.seoDescription,
        showInNav: next.showInNav,
        navLabel: next.navLabel,
        sortOrder: next.sortOrder,
        version: next.version,
        updatedById: next.updatedById,
        updatedAt: next.updatedAt,
      })
      .where(eq(cmsPages.id, id)),
    client
      .insert(cmsPageVersions)
      .values(snapshotValues(next, actor.userId, now)),
  ])

  return getCmsPage(id)
}

/** Shared lifecycle writer: bumps the version and snapshots the result. */
async function applyStatus(
  page: PageRow,
  status: CmsPageStatus,
  actor: CmsActor,
  patch: { publishedAt?: string | null; scheduledFor?: string | null },
): Promise<CmsPageListItem> {
  const client = await db()
  const now = new Date().toISOString()
  const next: PageRow = {
    ...page,
    ...patch,
    status,
    version: nextVersion(page.version),
    updatedById: actor.userId,
    updatedAt: now,
    publishedById:
      status === 'published' ? actor.userId : page.publishedById,
  }

  await runBatch(client, [
    client
      .update(cmsPages)
      .set({
        status: next.status,
        publishedAt: next.publishedAt,
        scheduledFor: next.scheduledFor,
        version: next.version,
        updatedById: next.updatedById,
        updatedAt: next.updatedAt,
        publishedById: next.publishedById,
      })
      .where(eq(cmsPages.id, page.id)),
    client
      .insert(cmsPageVersions)
      .values(snapshotValues(next, actor.userId, now)),
  ])

  return getCmsPage(page.id)
}

/** Publishes now. Re-publishing an already-live page is a no-op refresh. */
export async function publishCmsPage(
  id: string,
  actor: CmsActor,
): Promise<CmsPageListItem> {
  const client = await db()
  const page = await pageOrThrow(client, id)
  if (page.status !== 'published') assertTransition(page.status, 'published')
  return applyStatus(page, 'published', actor, {
    publishedAt: page.publishedAt ?? new Date().toISOString(),
    scheduledFor: null,
  })
}

/** Schedules a future publication; the 5-minute cron promotes it. */
export async function scheduleCmsPage(
  id: string,
  input: CmsPageSchedule,
  actor: CmsActor,
): Promise<CmsPageListItem> {
  const client = await db()
  const page = await pageOrThrow(client, id)
  if (page.status !== 'scheduled') assertTransition(page.status, 'scheduled')

  const now = new Date().toISOString()
  if (input.scheduledFor <= now) {
    throw smsFieldError('scheduledFor', 'Scheduled time must be in the future.')
  }
  return applyStatus(page, 'scheduled', actor, {
    publishedAt: null,
    scheduledFor: input.scheduledFor,
  })
}

/** Returns a live/scheduled page to draft (removes it from the site). */
export async function unpublishCmsPage(
  id: string,
  actor: CmsActor,
): Promise<CmsPageListItem> {
  const client = await db()
  const page = await pageOrThrow(client, id)
  if (page.status === 'draft') return getCmsPage(id)
  assertTransition(page.status, 'draft')
  return applyStatus(page, 'draft', actor, {
    publishedAt: null,
    scheduledFor: null,
  })
}

export async function archiveCmsPage(
  id: string,
  actor: CmsActor,
): Promise<CmsPageListItem> {
  const client = await db()
  const page = await pageOrThrow(client, id)
  assertTransition(page.status, 'archived')
  return applyStatus(page, 'archived', actor, { scheduledFor: null })
}

/**
 * Copies an older snapshot's content forward as a NEW draft version.
 * The page must be re-published deliberately, so a rollback can never
 * put unreviewed text live by accident.
 */
export async function restoreCmsPageVersion(
  id: string,
  version: number,
  actor: CmsActor,
): Promise<CmsPageListItem> {
  const client = await db()
  const page = await pageOrThrow(client, id)
  const [snapshot] = await client
    .select()
    .from(cmsPageVersions)
    .where(
      and(
        eq(cmsPageVersions.pageId, id),
        eq(cmsPageVersions.version, version),
      ),
    )
    .limit(1)
  if (!snapshot) throw smsNotFound('Version not found.')

  const now = new Date().toISOString()
  const next: PageRow = {
    ...page,
    title: snapshot.title,
    summary: snapshot.summary,
    body: snapshot.body,
    seoTitle: snapshot.seoTitle,
    seoDescription: snapshot.seoDescription,
    status: 'draft',
    publishedAt: null,
    scheduledFor: null,
    version: nextVersion(page.version),
    updatedById: actor.userId,
    updatedAt: now,
  }

  await runBatch(client, [
    client
      .update(cmsPages)
      .set({
        title: next.title,
        summary: next.summary,
        body: next.body,
        seoTitle: next.seoTitle,
        seoDescription: next.seoDescription,
        status: next.status,
        publishedAt: next.publishedAt,
        scheduledFor: next.scheduledFor,
        version: next.version,
        updatedById: next.updatedById,
        updatedAt: next.updatedAt,
      })
      .where(eq(cmsPages.id, id)),
    client
      .insert(cmsPageVersions)
      .values(snapshotValues(next, actor.userId, now)),
  ])

  return getCmsPage(id)
}

/** Deletes a draft page and its history (published pages are archived). */
export async function deleteCmsPage(id: string): Promise<void> {
  const client = await db()
  const page = await pageOrThrow(client, id)
  if (page.status !== 'draft') {
    throw smsConflict('Only draft pages can be deleted. Archive it instead.')
  }
  await client.delete(cmsPages).where(eq(cmsPages.id, id))
}

// ---------------------------------------------------------------------------
// Public reads (published-only)
// ---------------------------------------------------------------------------

/**
 * One published page by slug. Draft/scheduled/archived pages, future
 * publication dates and unknown slugs all answer the same generic 404.
 */
export async function getPublicCmsPage(
  slug: string,
  now: string = new Date().toISOString(),
): Promise<PublicCmsPage> {
  const client = await db()
  const [row] = await client
    .select()
    .from(cmsPages)
    .where(eq(cmsPages.slug, slug))
    .limit(1)
  if (!row || !isPubliclyVisible(row, now)) {
    throw smsNotFound('Page not found.')
  }
  return publicCmsPageSchema.parse({
    slug: row.slug,
    title: row.title,
    summary: row.summary,
    body: row.body,
    seoTitle: row.seoTitle,
    seoDescription: row.seoDescription,
    publishedAt: row.publishedAt,
    updatedAt: row.updatedAt,
  }) as PublicCmsPage
}

/** Published pages opted into the public navigation, in display order. */
export async function getPublicCmsNav(
  now: string = new Date().toISOString(),
): Promise<PublicCmsNavItem[]> {
  const client = await db()
  const rows = await client
    .select({
      slug: cmsPages.slug,
      title: cmsPages.title,
      navLabel: cmsPages.navLabel,
      sortOrder: cmsPages.sortOrder,
      status: cmsPages.status,
      publishedAt: cmsPages.publishedAt,
    })
    .from(cmsPages)
    .where(
      and(eq(cmsPages.status, 'published'), eq(cmsPages.showInNav, true)),
    )
    .orderBy(asc(cmsPages.sortOrder), asc(cmsPages.title))

  const data = rows
    .filter((row) => isPubliclyVisible(row, now))
    .map((row) => ({
      slug: row.slug,
      label: row.navLabel || row.title,
      sortOrder: row.sortOrder,
    }))

  return publicCmsNavListSchema.parse({ data }).data as PublicCmsNavItem[]
}

// ---------------------------------------------------------------------------
// Scheduled publication (cron)
// ---------------------------------------------------------------------------

/**
 * Promotes due `scheduled` pages to `published`. Each promotion is claimed
 * with a conditional UPDATE so overlapping cron runs cannot double-publish
 * or double-snapshot a page.
 */
export async function publishDueCmsPages(
  client: SmsDb,
  now: string = new Date().toISOString(),
): Promise<{ published: number }> {
  const due = await client
    .select({ id: cmsPages.id, version: cmsPages.version })
    .from(cmsPages)
    .where(
      and(eq(cmsPages.status, 'scheduled'), lte(cmsPages.scheduledFor, now)),
    )
    .orderBy(asc(cmsPages.scheduledFor))
    .limit(50)

  let published = 0
  for (const item of due) {
    const version = nextVersion(item.version)
    const [claimed] = await client
      .update(cmsPages)
      .set({
        status: 'published',
        publishedAt: now,
        scheduledFor: null,
        version,
        updatedAt: now,
      })
      .where(and(eq(cmsPages.id, item.id), eq(cmsPages.status, 'scheduled')))
      .returning({ id: cmsPages.id })

    if (!claimed) continue

    const [row] = await client
      .select()
      .from(cmsPages)
      .where(eq(cmsPages.id, item.id))
      .limit(1)
    if (row) {
      await client
        .insert(cmsPageVersions)
        .values(snapshotValues(row, null, now))
    }
    published += 1
  }

  return { published }
}
