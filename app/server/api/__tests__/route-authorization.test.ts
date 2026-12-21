/**
 * Phase 1 gate — route authorization contract.
 *
 * Every endpoint under `server/api/v1` must either be on the explicit
 * public/authenticated-only allowlist below, or declare a permission
 * guard. A new route that forgets `requirePermission` fails this test
 * instead of silently shipping an unauthenticated data surface.
 *
 * It also proves no route guards on a permission slug that the seeded
 * catalog does not define — a typo there would otherwise produce a
 * permanent 403 for every role including super_admin's explicit checks.
 */
import { readdirSync, readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { PERMISSION_SLUGS } from '../../../database/seeds/catalog'

const API_ROOT = resolve(process.cwd(), 'server/api/v1')

/** Intentionally anonymous: auth entry points, public reads, webhooks. */
const PUBLIC_ROUTES = [
  'server/api/v1/auth/forgot-password.post.ts',
  'server/api/v1/auth/invitations/accept.post.ts',
  'server/api/v1/auth/login.post.ts',
  'server/api/v1/auth/logout.post.ts',
  'server/api/v1/auth/mfa/verify.post.ts',
  'server/api/v1/auth/phone/request-code.post.ts',
  'server/api/v1/auth/phone/set-password.post.ts',
  'server/api/v1/auth/phone/verify-code.post.ts',
  'server/api/v1/auth/reset-password.post.ts',
  'server/api/v1/health.get.ts',
  'server/api/v1/newsletter/subscribe.post.ts',
  'server/api/v1/newsletter/unsubscribe.post.ts',
  'server/api/v1/payments/paystack/webhook.post.ts',
  'server/api/v1/public/academics.get.ts',
  'server/api/v1/public/admissions/applications.post.ts',
  'server/api/v1/public/admissions/documents.post.ts',
  'server/api/v1/public/admissions/status.get.ts',
  'server/api/v1/public/contact.post.ts',
  'server/api/v1/public/events/index.get.ts',
  'server/api/v1/public/gallery/albums/[id].get.ts',
  'server/api/v1/public/gallery/albums/index.get.ts',
  'server/api/v1/public/gallery/images/[imageId].get.ts',
  'server/api/v1/public/logo.get.ts',
  'server/api/v1/public/news/[id].get.ts',
  'server/api/v1/public/news/index.get.ts',
  'server/api/v1/public/pages/[slug].get.ts',
  'server/api/v1/public/pages/index.get.ts',
  'server/api/v1/public/results/index.get.ts',
  'server/api/v1/public/school-settings.get.ts',
  'server/api/v1/public/stats.get.ts',
  // Device-authenticated, not user-authenticated: the gate reader proves
  // itself with a hashed x-device-token checked inside the service.
  'server/api/v1/security/devices/[id]/sync.post.ts',
]

/**
 * Self/account surfaces: authentication is the correct gate because the
 * route only touches the caller's own record. These must never gain a
 * cross-user read/write without a permission guard.
 */
const AUTHENTICATED_ONLY_ROUTES = [
  'server/api/v1/auth/change-password.post.ts',
  'server/api/v1/auth/me.get.ts',
  'server/api/v1/auth/mfa/confirm.post.ts',
  'server/api/v1/auth/mfa/disable.post.ts',
  'server/api/v1/auth/mfa/enroll.post.ts',
  'server/api/v1/me/change-password.post.ts',
  'server/api/v1/me/notification-preferences.get.ts',
  'server/api/v1/me/notification-preferences.patch.ts',
  'server/api/v1/me/profile.patch.ts',
  'server/api/v1/me/push-subscriptions/[id].delete.ts',
  'server/api/v1/me/push-subscriptions/index.get.ts',
  'server/api/v1/me/push-subscriptions/index.post.ts',
  'server/api/v1/my/school-settings.get.ts',
  'server/api/v1/payments/paystack/config.get.ts',
  'server/api/v1/school-settings/logo/index.get.ts',
]

const GUARD_RE = /require(User|Permission|AnyPermission|Role)\(/
const PERMISSION_GUARD_RE = /require(Permission|AnyPermission|Role)\(/

function routeFiles(): string[] {
  const found: string[] = []
  const walk = (dir: string): void => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const full = resolve(dir, entry.name)
      if (entry.isDirectory()) {
        walk(full)
      } else if (entry.name.endsWith('.ts')) {
        found.push(full)
      }
    }
  }
  walk(API_ROOT)
  return found.sort()
}

function relative(file: string): string {
  return file.slice(resolve(process.cwd()).length + 1).replace(/\\/g, '/')
}

function permissionSlugs(source: string): string[] {
  const slugs = new Set<string>()
  for (const match of source.matchAll(
    /requirePermission\(\s*event\s*,\s*'([^']+)'/g,
  )) {
    slugs.add(match[1]!)
  }
  for (const match of source.matchAll(
    /requireAnyPermission\(\s*event\s*,\s*\[([^\]]*)\]/g,
  )) {
    for (const inner of match[1]!.matchAll(/'([^']+)'/g)) {
      slugs.add(inner[1]!)
    }
  }
  return [...slugs]
}

const files = routeFiles()

describe('route authorization contract', () => {
  it('enumerates the API surface', () => {
    // Guards against the walker silently finding nothing.
    expect(files.length).toBeGreaterThan(350)
  })

  it('has exactly the reviewed anonymous routes', () => {
    const unguarded = files
      .filter((file) => !GUARD_RE.test(readFileSync(file, 'utf8')))
      .map(relative)
    expect(unguarded).toEqual(PUBLIC_ROUTES)
  })

  it('has exactly the reviewed authenticated-only routes', () => {
    const authenticatedOnly = files
      .filter((file) => {
        const source = readFileSync(file, 'utf8')
        return GUARD_RE.test(source) && !PERMISSION_GUARD_RE.test(source)
      })
      .map(relative)
    expect(authenticatedOnly).toEqual(AUTHENTICATED_ONLY_ROUTES)
  })

  it('guards every remaining route with a permission or role', () => {
    const guarded = files.filter((file) => {
      const source = readFileSync(file, 'utf8')
      return GUARD_RE.test(source) && PERMISSION_GUARD_RE.test(source)
    })
    expect(guarded.length).toBe(
      files.length - PUBLIC_ROUTES.length - AUTHENTICATED_ONLY_ROUTES.length,
    )
  })

  it('only guards on permission slugs that exist in the catalog', () => {
    const catalog = new Set<string>(PERMISSION_SLUGS)
    const unknown: string[] = []
    for (const file of files) {
      for (const slug of permissionSlugs(readFileSync(file, 'utf8'))) {
        if (!catalog.has(slug)) unknown.push(`${relative(file)} → ${slug}`)
      }
    }
    expect(unknown).toEqual([])
  })
})
