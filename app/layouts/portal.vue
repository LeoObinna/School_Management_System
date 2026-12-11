<script setup lang="ts">
/**
 * Role-portal shell. Applied explicitly via definePageMeta({ layout: 'portal' })
 * on /portal/* pages; the audience is derived from the route so admins
 * inspecting a portal see that portal's navigation.
 */
import { useAuthStore } from '~/stores/auth'
import {
  primaryPortalRole,
  type PortalRole,
} from '~/utils/portal'

const auth = useAuthStore()
const route = useRoute()

const audience = computed<PortalRole>(() => {
  const match = route.path.match(/^\/portal\/(student|parent|teacher)(?:\/|$)/)
  if (match) return match[1] as PortalRole
  return primaryPortalRole(auth.roles) ?? 'student'
})
</script>

<template>
  <ShellChrome :audience="audience">
    <slot />
  </ShellChrome>
</template>
