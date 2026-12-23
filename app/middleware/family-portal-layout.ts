/**
 * Shows a shared page (results, assignments) inside the pupil or parent
 * portal frame when a pupil or parent opens it, instead of the staff
 * frame. Staff, teachers and admins keep the staff frame. Earlier a
 * pupil following "View results" landed in the staff portal with a
 * permission error (workflow audit, December 2026, finding 10).
 */
import { useAuthStore } from '~/stores/auth'
import { landingPathForRoles } from '~/utils/portal'

export default defineNuxtRouteMiddleware(() => {
  const auth = useAuthStore()
  const home = landingPathForRoles(auth.roles)
  if (home === '/portal/student' || home === '/portal/parent') {
    setPageLayout('portal')
  }
})
