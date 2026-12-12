<script setup lang="ts">
import { eventsApi } from '~/services/events'
import { formatApiError } from '~/utils/errors'
import type { SchoolEventListItem } from '~/shared/types'

definePageMeta({ layout: 'portal', permissions: ['events.view'] })

const events = ref<SchoolEventListItem[]>([])
const loading = ref(true)
const error = ref<string | null>(null)

const upcoming = computed(() =>
  events.value.filter(
    (event) => new Date(event.startsAt).getTime() >= Date.now(),
  ),
)
const past = computed(() =>
  events.value
    .filter((event) => new Date(event.startsAt).getTime() < Date.now())
    .reverse(),
)

function formatDateTime(value: string): string {
  const date = new Date(value)
  return Number.isNaN(date.getTime())
    ? value
    : date.toLocaleString('en-NG', {
        day: 'numeric',
        month: 'short',
        year: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
      })
}

async function loadEvents() {
  loading.value = true
  error.value = null
  try {
    const result = await eventsApi.list({ status: 'published', perPage: 50 })
    events.value = result.data
  } catch (e) {
    error.value = formatApiError(e)
  } finally {
    loading.value = false
  }
}

onMounted(loadEvents)
</script>

<template>
  <div class="space-y-6">
    <VcsPageHeader
      title="Events"
      description="School events published for families."
    />

    <VcsLoadingState v-if="loading" variant="cards" :count="3" label="Loading events" />

    <VcsCard v-else-if="error">
      <div class="flex flex-wrap items-center justify-between gap-3 text-body-sm text-danger" role="alert">
        <p>{{ error }}</p>
        <VcsButton size="sm" variant="secondary" @click="loadEvents">Retry</VcsButton>
      </div>
    </VcsCard>

    <VcsCard v-else-if="events.length === 0" flush>
      <VcsEmptyState
        title="No events published"
        description="School events will appear here once they are published."
      />
    </VcsCard>

    <template v-else>
      <section v-if="upcoming.length" class="space-y-4">
        <h2 class="text-h5 text-text-primary">Upcoming</h2>
        <ul class="space-y-4">
          <li v-for="event in upcoming" :key="event.id">
            <VcsCard flush>
              <div class="p-6">
                <div class="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <h3 class="text-h5 text-text-primary">{{ event.title }}</h3>
                    <p class="mt-1 text-body-sm text-text-secondary">
                      {{ formatDateTime(event.startsAt) }}
                      <template v-if="event.endsAt">
                        – {{ formatDateTime(event.endsAt) }}
                      </template>
                    </p>
                    <p v-if="event.location" class="mt-1 text-body-sm text-text-muted">
                      {{ event.location }}
                    </p>
                  </div>
                  <VcsStatusBadge :status="event.status" />
                </div>
                <p
                  v-if="event.description"
                  class="mt-4 whitespace-pre-line text-body-sm text-text-secondary"
                >
                  {{ event.description }}
                </p>
              </div>
            </VcsCard>
          </li>
        </ul>
      </section>

      <section v-if="past.length" class="space-y-4">
        <h2 class="text-h5 text-text-primary">Past</h2>
        <ul class="space-y-4">
          <li v-for="event in past" :key="event.id">
            <VcsCard flush>
              <div class="p-6">
                <div class="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <h3 class="text-body font-semibold text-text-primary">{{ event.title }}</h3>
                    <p class="mt-1 text-body-sm text-text-secondary">
                      {{ formatDateTime(event.startsAt) }}
                    </p>
                  </div>
                  <VcsStatusBadge :status="event.status" />
                </div>
              </div>
            </VcsCard>
          </li>
        </ul>
      </section>
    </template>
  </div>
</template>
