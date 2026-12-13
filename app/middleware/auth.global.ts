/**
 * Global client-side route guard (UX only — README §25: the Nitro
 * server middleware is authoritative).
 *
 * Pages opt out of auth via definePageMeta({ public: true }) or live
 * under /auth, and can declare required permission slugs via
 * definePageMeta({ permissions: ['students.view'] }).
 *
 * Phase 16A: student/parent/teacher accounts are routed to their
 * /portal/* home instead of the staff dashboard (landingPathForRoles).
 * Phase 18A: `/` is the public homepage; the staff dashboard moved to
 * /dashboard.
 */
import { useAuthStore } from '~/stores/auth'
import { landingPathForRoles } from '~/utils/portal'
import {
  CREDENTIAL_SETUP_PATH,
  needsCredentialSetup,
} from '~/utils/credential-setup'

export default defineNuxtRouteMiddleware(async (to) => {
  const auth = useAuthStore()
  const isAuthRoute = to.path.startsWith('/auth')
  const isPublic = to.meta.public === true || isAuthRoute
  const isCredentialSetup = to.path === CREDENTIAL_SETUP_PATH

  // Forward the HttpOnly session cookie during SSR so protected,
  // role-dependent markup is rendered with the same auth state on both
  // server and client. This is still only UX; API middleware enforces RBAC.
  if (import.meta.server) {
    const { cookie } = useRequestHeaders(['cookie'])
    await auth.ensureInitialized(cookie ? { cookie } : undefined)
  } else {
    await auth.ensureInitialized()
  }

  // The setup page needs a session: without one there is nothing to secure.
  if (isCredentialSetup && !auth.isAuthenticated) {
    return navigateTo({
      path: '/auth/login',
      query: { redirect: to.fullPath },
    })
  }

  if (!isPublic && !auth.isAuthenticated) {
    return navigateTo({
      path: '/auth/login',
      query: { redirect: to.fullPath },
    })
  }

  // Forced credential setup: the server rejects every other API call, so
  // send unfinished accounts straight to the only page that works.
  if (auth.isAuthenticated && needsCredentialSetup(auth.user) && !isCredentialSetup) {
    return navigateTo(CREDENTIAL_SETUP_PATH)
  }

  // Setup completed (or not needed): the setup page has nothing to show.
  if (
    isCredentialSetup &&
    auth.isAuthenticated &&
    !needsCredentialSetup(auth.user)
  ) {
    return navigateTo(landingPathForRoles(auth.roles))
  }

  if (isAuthRoute && auth.isAuthenticated && !isCredentialSetup) {
    return navigateTo(landingPathForRoles(auth.roles))
  }

  // Phase 18A: `/` is the public homepage; the staff dashboard lives at
  // /dashboard. Portal-role users who navigate to the staff dashboard are
  // sent to their portal home instead (staff/admin stay).
  if (auth.isAuthenticated && to.path === '/dashboard') {
    const landing = landingPathForRoles(auth.roles)
    if (landing !== '/dashboard') {
      return navigateTo(landing)
    }
  }

  // Role portals are not interchangeable: a student opening the parent or
  // teacher portal is redirected to their own home (admins may inspect
  // every portal).
  const portalMatch = to.path.match(/^\/portal\/(student|parent|teacher)(?:\/|$)/)
  if (portalMatch && auth.isAuthenticated) {
    const expected = portalMatch[1] as 'student' | 'parent' | 'teacher'
    const isAdmin = auth.hasRole('admin', 'super_admin')
    if (!auth.hasRole(expected) && !isAdmin) {
      return navigateTo(landingPathForRoles(auth.roles))
    }
  }

  const required = Array.isArray(to.meta.permissions)
    ? (to.meta.permissions as string[])
    : []
  if (required.length > 0 && !required.every((permission) => auth.can(permission))) {
    throw createError({
      statusCode: 403,
      statusMessage: 'Forbidden',
      message: 'You do not have access to this page.',
      fatal: true,
    })
  }
})
