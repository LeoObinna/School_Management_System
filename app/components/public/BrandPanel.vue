<script setup lang="ts">
/**
 * Branded stand-in for the public hero photographs.
 *
 * Served entirely from this site's own assets (crest + motto on the brand
 * navy), so it never depends on a third-party image service. Pass `src`
 * once the school supplies a real photograph (e.g. a file placed under
 * public/images/) and the photo is shown instead.
 */
withDefaults(
  defineProps<{
    src?: string
    alt?: string
    eager?: boolean
  }>(),
  { src: undefined, alt: '', eager: false },
)
</script>

<template>
  <img
    v-if="src"
    :src="src"
    :alt="alt"
    class="aspect-[4/3] w-full rounded-xl object-cover shadow-md"
    width="1024"
    height="768"
    :loading="eager ? 'eager' : 'lazy'"
  >
  <div
    v-else
    class="relative flex aspect-[4/3] w-full flex-col items-center justify-center overflow-hidden rounded-xl bg-brand-primary px-8 text-center shadow-md"
    role="img"
    aria-label="Victorious Children School crest — Not to Equal, But to Excel"
  >
    <div
      class="pointer-events-none absolute inset-4 rounded-lg border border-white/15"
      aria-hidden="true"
    />
    <div
      class="pointer-events-none absolute inset-y-0 left-0 w-1.5 bg-brand-accent"
      aria-hidden="true"
    />
    <img
      src="/logo.png"
      alt=""
      class="h-24 w-24 rounded-2xl bg-white object-contain p-2 shadow-lg sm:h-28 sm:w-28"
      width="112"
      height="112"
      :loading="eager ? 'eager' : 'lazy'"
    >
    <p
      class="mt-6 text-xs font-semibold uppercase tracking-[0.25em] text-brand-accent"
      aria-hidden="true"
    >
      Ojodu • Lagos
    </p>
    <p
      class="mt-3 font-display text-2xl italic text-white sm:text-3xl"
      aria-hidden="true"
    >
      Not to Equal, But to Excel
    </p>
    <div class="mt-4 h-px w-24 bg-brand-accent/70" aria-hidden="true" />
    <p
      class="mt-4 text-[0.6875rem] font-semibold uppercase tracking-[0.2em] text-white/80"
      aria-hidden="true"
    >
      Christian • Academic excellence • Character
    </p>
  </div>
</template>
