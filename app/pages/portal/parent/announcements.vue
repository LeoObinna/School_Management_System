<script setup lang="ts">
import { announcementsApi } from '~/services/communication'
import { formatApiError } from '~/utils/errors'
import type { AnnouncementListItem } from '~/shared/types'

definePageMeta({ layout: 'portal', permissions: ['announcements.view'] })

const announcements = ref<AnnouncementListItem[]>([])
const loading = ref(true)
const error = ref<string | null>(null)
const page = ref(1)
const perPage = 10
const total = ref(0)
const lastPage = ref(1)

function formatDate(value: string | null): string {
  if (!value) return '—'
  const date = new Date(value)
  return Number.isNaN(date.getTime())
    ? value
    : date.toLocaleDateString('en-NG', {
        day: 'numeric',
        month: 'short',
        year: 'numeric',
      })
}

async function loadAnnouncements() {
  loading.value = true
  error.value = null
  try {
    const result = await announcementsApi.list({
      page: page.value,
      perPage,
      status: 'published',
    })
    announcements.value = result.data
    total.value = result.meta.total
    lastPage.value = result.meta.lastPage
  } catch (e) {
    error.value = formatApiError(e)
  } finally {
    loading.value = false
  }
}

onMounted(loadAnnouncements)
</script>

<template>
  <div class="space-y-6">
    <VcsPageHeader
      title="Announcements"
      description="Notices published by the school for families."
    />

    <VcsLoadingState v-if="loading" variant="cards" :count="3" label="Loading announcements" />

    <VcsCard v-else-if="error">
      <div class="flex flex-wrap items-center justify-between gap-3 text-body-sm text-danger" role="alert">
        <p>{{ error }}</p>
        <VcsButton size="sm" variant="secondary" @click="loadAnnouncements">Retry</VcsButton>
      </div>
    </VcsCard>

    <VcsCard v-else-if="announcements.length === 0" flush>
      <VcsEmptyState
        title="No announcements yet"
        description="School notices will appear here once they are published."
      />
    </VcsCard>

    <ul v-else class="space-y-4">
      <li v-for="announcement in announcements" :key="announcement.id">
        <VcsCard flush>
          <div class="p-6">
            <div class="flex flex-wrap items-start justify-between gap-3">
              <div>
                <h2 class="text-h5 text-text-primary">{{ announcement.title }}</h2>
                <p class="mt-1 text-body-sm text-text-muted">
                  {{ formatDate(announcement.publishedAt ?? announcement.createdAt) }}
                  <template v-if="announcement.authorName">
                    · {{ announcement.authorName }}
                  </template>
                </p>
              </div>
              <VcsStatusBadge :status="announcement.status" />
            </div>
            <p
              v-if="announcement.body"
              class="mt-4 whitespace-pre-line text-body-sm text-text-secondary"
            >
              {{ announcement.body }}
            </p>
          </div>
        </VcsCard>
      </li>
    </ul>

    <div
      v-if="lastPage > 1"
      class="flex flex-wrap items-center justify-between gap-3"
    >
      <VcsButton
        size="sm"
        variant="secondary"
        :disabled="page <= 1"
        @click="page--; loadAnnouncements()"
      >
        Previous
      </VcsButton>
      <span class="text-body-sm text-text-secondary">
        Page {{ page }} of {{ lastPage }} ({{ total }} total)
      </span>
      <VcsButton
        size="sm"
        variant="secondary"
        :disabled="page >= lastPage"
        @click="page++; loadAnnouncements()"
      >
        Next
      </VcsButton>
    </div>
  </div>
</template>
