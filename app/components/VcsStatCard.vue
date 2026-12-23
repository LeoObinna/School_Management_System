<script setup lang="ts">
/**
 * VcsStatCard — single KPI tile for dashboards (08 §30). Values are
 * presentational only (format upstream). Optional icon slot; `hint`
 * carries subtext such as a period or comparison.
 */
defineProps<{
  label: string
  value: string | number
  hint?: string
  /**
   * While true a placeholder replaces the value, so a figure still
   * loading is never read as ₦0.00 (workflow audit, December 2026).
   */
  loading?: boolean
}>()
</script>

<template>
  <div class="rounded-lg border border-border-default bg-surface p-5">
    <div class="flex items-center justify-between gap-3">
      <p class="text-label uppercase tracking-[0.08em] text-text-secondary">
        {{ label }}
      </p>
      <span
        v-if="$slots.icon"
        class="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-brand-primary/10 text-brand-primary"
      >
        <slot name="icon" />
      </span>
    </div>
    <p v-if="loading" class="mt-2 h-8" aria-busy="true">
      <span class="block h-7 w-28 animate-pulse rounded bg-surface-muted" />
      <span class="sr-only">Loading</span>
    </p>
    <p v-else class="mt-2 text-h4 font-semibold text-text-primary">{{ value }}</p>
    <p v-if="hint" class="mt-1 text-body-sm text-text-muted">{{ hint }}</p>
  </div>
</template>
