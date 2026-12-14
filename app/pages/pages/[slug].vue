<script setup lang="ts">
/**
 * Public CMS page (Phase 8). Renders one PUBLISHED, editor-managed page.
 *
 * The body is plain text/Markdown source and is rendered as text with
 * blank-line paragraphs — never `v-html`, so editor content cannot inject
 * markup. Draft, scheduled, archived and unknown slugs all land on the
 * same not-found state.
 */
definePageMeta({ layout: 'public', public: true })

const route = useRoute()
const slug = route.params.slug as string

const { data: page } = await usePublicCmsPage(slug)

// Unpublished/unknown slugs render the friendly not-found state AND answer
// a real 404 so the page cannot be indexed or cached as a live page.
const requestEvent = useRequestEvent()
if (!page.value && requestEvent) {
  setResponseStatus(requestEvent, 404)
}

usePublicSeo({
  title: page.value?.seoTitle ?? page.value?.title ?? 'Page not found',
  description:
    page.value?.seoDescription ??
    page.value?.summary ??
    page.value?.body.slice(0, 160) ??
    'Victorious Children School, Ojodu, Lagos.',
  path: `/pages/${slug}`,
})

const paragraphs = computed(() =>
  (page.value?.body ?? '')
    .split(/\n{2,}/)
    .map((part) => part.trim())
    .filter(Boolean),
)
</script>

<template>
  <div>
    <section class="bg-surface-muted">
      <div class="mx-auto max-w-content px-5 py-16 md:px-6 md:py-20 xl:px-8">
        <template v-if="page">
          <p
            class="text-label font-medium uppercase tracking-wide text-brand-accent-text"
          >
            {{ page.title }}
          </p>
          <h1
            class="mt-3 max-w-4xl font-display text-h1 font-semibold text-brand-primary"
          >
            {{ page.seoTitle ?? page.title }}
          </h1>
          <p v-if="page.summary" class="mt-4 max-w-2xl text-body-lg text-text-secondary">
            {{ page.summary }}
          </p>
        </template>
        <h1
          v-else
          class="font-display text-h1 font-semibold text-brand-primary"
        >
          Page not found
        </h1>
      </div>
    </section>

    <section class="bg-surface">
      <div class="mx-auto max-w-prose px-5 py-16 md:px-6 md:py-20">
        <template v-if="page">
          <div class="space-y-5">
            <p
              v-for="(paragraph, index) in paragraphs"
              :key="index"
              class="whitespace-pre-line text-body-lg text-text-primary"
            >
              {{ paragraph }}
            </p>
          </div>
          <p
            v-if="page.publishedAt"
            class="mt-10 text-caption text-text-muted"
          >
            Last updated {{ formatPublicDate(page.updatedAt) }}
          </p>
        </template>
        <VcsEmptyState
          v-else
          title="This page is not available"
          description="It may have been moved, or the link may be incorrect."
        />
        <div class="mt-10">
          <VcsButton to="/" variant="ghost">← Back to home</VcsButton>
        </div>
      </div>
    </section>
  </div>
</template>
