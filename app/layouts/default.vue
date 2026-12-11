<script setup lang="ts">
/**
 * Default authenticated layout — used by pages that do not pick a shell
 * explicitly. It renders the staff chrome for staff/admin accounts and
 * the matching role portal for students/parents/teachers, so no page can
 * fall back to an unstyled or wrong-audience shell.
 */
import { useAuthStore } from '~/stores/auth'
import { primaryPortalRole } from '~/utils/portal'

const auth = useAuthStore()
const audience = computed(() => primaryPortalRole(auth.roles) ?? 'staff')
</script>

<template>
  <ShellChrome :audience="audience">
    <slot />
  </ShellChrome>
</template>
