<script setup lang="ts">
/**
 * Shared authentication shell (Phase 19 H-2). Applied via
 * definePageMeta({ layout: 'auth', public: true }). Provides one
 * centered card on the cream brand surface so login / forgot-password /
 * reset-password share a single chrome. Auth pages are a focused,
 * single-primary-action surface with no global navigation (08 §46, §64).
 *
 * There is intentionally NO layouts/default.vue; every shell (public,
 * portal, staff, auth) is applied explicitly.
 */
</script>

<template>
  <div class="flex min-h-screen items-center justify-center bg-surface-muted px-4 py-10">
    <div class="w-full max-w-md rounded-xl border border-border-default bg-surface p-8 shadow-sm">
      <slot />
    </div>
  </div>
</template>
