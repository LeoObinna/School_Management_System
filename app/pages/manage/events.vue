<script setup lang="ts">
import { useAuthStore } from '~/stores/auth'
import { eventsApi } from '~/services/events'
import { formatApiError } from '~/utils/errors'
import type {
  Audience,
  EventStatus,
  SchoolEventListItem,
} from '~/shared/types'

definePageMeta({ layout: 'staff', permissions: ['events.view'] })

const auth = useAuthStore()
const canManage = computed(() => auth.can('events.manage'))

// ---------------------------------------------------------------------------
// List + filters
// ---------------------------------------------------------------------------

const loading = ref(false)
const loadError = ref<string | null>(null)
const events = ref<SchoolEventListItem[]>([])

const page = ref(1)
const perPage = 20
const total = ref(0)
const lastPage = computed(() => Math.max(1, Math.ceil(total.value / perPage)))

const filters = reactive({
  search: '',
  status: '' as '' | EventStatus,
  audience: '' as '' | Audience,
})

const AUDIENCE_LABELS: Record<Audience, string> = {
  all: 'All',
  staff: 'Staff',
  teachers: 'Teachers',
  students: 'Students',
  parents: 'Parents',
  admins: 'Admins',
}

const STATUS_LABELS: Record<EventStatus, string> = {
  draft: 'Draft',
  published: 'Published',
  cancelled: 'Cancelled',
}

async function loadAll() {
  loading.value = true
  loadError.value = null
  try {
    const result = await eventsApi.list({
      page: page.value,
      perPage,
      search: filters.search || undefined,
      status: filters.status || undefined,
      audience: filters.audience || undefined,
    })
    events.value = result.data
    total.value = result.meta.total
  } catch (e) {
    loadError.value = formatApiError(e)
  } finally {
    loading.value = false
  }
}

function applyFilters() {
  page.value = 1
  void loadAll()
}

watch(
  () => [filters.status, filters.audience],
  () => applyFilters(),
)

onMounted(() => {
  void loadAll()
})

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function fmtDateTime(value: string | null): string {
  return value ? new Date(value).toLocaleString('en-NG') : '—'
}

function toLocalInput(iso: string | null): string {
  if (!iso) return ''
  return new Date(iso).toISOString().slice(0, 16)
}

// ---------------------------------------------------------------------------
// Create / edit modal
// ---------------------------------------------------------------------------

const formModalOpen = ref(false)
const editingId = ref<string | null>(null)
const formSaving = ref(false)
const formError = ref<string | null>(null)
const eventForm = reactive({
  title: '',
  description: '',
  startsAt: '',
  endsAt: '',
  location: '',
  audience: 'all' as Audience,
  status: 'draft' as EventStatus,
})

function resetForm() {
  Object.assign(eventForm, {
    title: '',
    description: '',
    startsAt: '',
    endsAt: '',
    location: '',
    audience: 'all',
    status: 'draft',
  })
}

function openCreate() {
  editingId.value = null
  resetForm()
  formError.value = null
  formModalOpen.value = true
}

function openEdit(row: SchoolEventListItem) {
  editingId.value = row.id
  Object.assign(eventForm, {
    title: row.title,
    description: row.description ?? '',
    startsAt: toLocalInput(row.startsAt),
    endsAt: toLocalInput(row.endsAt),
    location: row.location ?? '',
    audience: row.audience,
    status: (row.status as EventStatus) || 'draft',
  })
  formError.value = null
  formModalOpen.value = true
}

async function submitForm() {
  formSaving.value = true
  formError.value = null
  const body = {
    title: eventForm.title.trim(),
    description: eventForm.description.trim() || null,
    startsAt: new Date(eventForm.startsAt).toISOString(),
    endsAt: eventForm.endsAt ? new Date(eventForm.endsAt).toISOString() : null,
    location: eventForm.location.trim() || null,
    audience: eventForm.audience,
    status: eventForm.status,
  }
  try {
    if (editingId.value) {
      await eventsApi.update(editingId.value, body)
    } else {
      await eventsApi.create(body)
    }
    formModalOpen.value = false
    await loadAll()
  } catch (e) {
    formError.value = formatApiError(e)
  } finally {
    formSaving.value = false
  }
}

async function deleteEvent(row: SchoolEventListItem) {
  if (!window.confirm(`Delete event "${row.title}"?`)) return
  try {
    await eventsApi.del(row.id)
    await loadAll()
  } catch (e) {
    loadError.value = formatApiError(e)
  }
}
</script>

<template>
  <div class="space-y-6">
    <VcsPageHeader
      title="Events"
      description="School events, schedules and announcements."
    >
      <template v-if="canManage" #actions>
        <VcsButton @click="openCreate">New event</VcsButton>
      </template>
    </VcsPageHeader>

    <p v-if="loadError" class="rounded-md bg-danger/10 p-3 text-body-sm text-danger">
      {{ loadError }}
    </p>

    <!-- Filters -->
    <form class="flex flex-wrap items-end gap-3" @submit.prevent="applyFilters">
      <VcsInput
        v-model="filters.search"
        label="Search"
        type="search"
        placeholder="Search title, location…"
        class="w-full sm:w-72"
      />
      <VcsSelect
        v-model="filters.status"
        label="Status"
        :options="[
          { label: 'All statuses', value: '' },
          ...Object.entries(STATUS_LABELS).map(([value, label]) => ({ label, value })),
        ]"
        class="w-full sm:w-48"
      />
      <VcsSelect
        v-model="filters.audience"
        label="Audience"
        :options="[
          { label: 'All audiences', value: '' },
          ...Object.entries(AUDIENCE_LABELS).map(([value, label]) => ({ label, value })),
        ]"
        class="w-full sm:w-48"
      />
      <VcsButton type="submit" variant="secondary">Search</VcsButton>
    </form>

    <VcsCard v-if="loading" flush>
      <div class="p-6">
        <VcsLoadingState variant="rows" :count="3" label="Loading events" />
      </div>
    </VcsCard>
    <VcsCard v-else-if="events.length === 0" flush>
      <VcsEmptyState title="No events found." />
    </VcsCard>
    <VcsTable v-else>
      <template #caption>Events</template>
      <template #header>
        <tr>
          <th scope="col">Title</th>
          <th scope="col">Starts at</th>
          <th scope="col">Location</th>
          <th scope="col">Audience</th>
          <th scope="col">Status</th>
          <th scope="col">Created by</th>
          <th scope="col" class="text-right"><span class="sr-only">Actions</span></th>
        </tr>
      </template>
      <tr v-for="row in events" :key="row.id">
        <td class="font-medium text-text-primary">{{ row.title }}</td>
        <td class="whitespace-nowrap text-text-secondary">
          {{ fmtDateTime(row.startsAt) }}
        </td>
        <td class="text-text-secondary">{{ row.location || '—' }}</td>
        <td class="text-text-secondary">
          {{ AUDIENCE_LABELS[row.audience] }}
        </td>
        <td>
          <VcsStatusBadge :status="row.status" />
        </td>
        <td class="text-text-secondary">{{ row.createdByName || '—' }}</td>
        <td class="text-right">
          <div v-if="canManage" class="flex flex-wrap justify-end gap-2">
            <VcsButton size="sm" variant="ghost" @click="openEdit(row)">
              Edit
            </VcsButton>
            <VcsButton size="sm" variant="danger" @click="deleteEvent(row)">
              Delete
            </VcsButton>
          </div>
        </td>
      </tr>
    </VcsTable>

    <div
      v-if="total > 0"
      class="flex flex-wrap items-center justify-between gap-3 text-body-sm text-text-secondary"
    >
      <span>{{ total }} event(s) · page {{ page }} of {{ lastPage }}</span>
      <div class="flex gap-2">
        <VcsButton
          size="sm"
          variant="secondary"
          :disabled="page <= 1"
          @click="page--; void loadAll()"
        >
          Previous
        </VcsButton>
        <VcsButton
          size="sm"
          variant="secondary"
          :disabled="page >= lastPage"
          @click="page++; void loadAll()"
        >
          Next
        </VcsButton>
      </div>
    </div>

    <!-- Create / edit event -->
    <VcsModal
      :open="formModalOpen"
      :title="editingId ? 'Edit event' : 'New event'"
      size="lg"
      @close="formModalOpen = false"
    >
      <form class="space-y-4" @submit.prevent="submitForm">
        <p v-if="formError" class="rounded-md bg-danger/10 p-3 text-body-sm text-danger">
          {{ formError }}
        </p>
        <VcsInput
          v-model="eventForm.title"
          label="Title"
          required
          :maxlength="255"
        />
        <div class="space-y-1.5">
          <label
            for="event-description"
            class="block text-body-sm font-semibold text-text-primary"
          >
            Description
          </label>
          <textarea
            id="event-description"
            v-model="eventForm.description"
            rows="4"
            maxlength="20000"
            class="w-full rounded-md border border-border-strong bg-surface px-3.5 py-2.5 text-body text-text-primary placeholder:text-text-muted focus:border-brand-primary focus:outline-none focus:ring-2 focus:ring-brand-primary/25"
          />
        </div>
        <div class="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <VcsInput
            v-model="eventForm.startsAt"
            label="Starts at"
            type="datetime-local"
            required
          />
          <VcsInput
            v-model="eventForm.endsAt"
            label="Ends at"
            type="datetime-local"
          />
          <VcsInput
            v-model="eventForm.location"
            label="Location"
            :maxlength="255"
          />
          <VcsSelect
            v-model="eventForm.audience"
            label="Audience"
            :options="
              Object.entries(AUDIENCE_LABELS).map(([value, label]) => ({ label, value }))
            "
          />
          <VcsSelect
            v-model="eventForm.status"
            label="Status"
            :options="
              Object.entries(STATUS_LABELS).map(([value, label]) => ({ label, value }))
            "
          />
        </div>
      </form>
      <template #footer>
        <VcsButton variant="secondary" @click="formModalOpen = false">Cancel</VcsButton>
        <VcsButton :loading="formSaving" @click="submitForm">
          {{ formSaving ? 'Saving…' : 'Save event' }}
        </VcsButton>
      </template>
    </VcsModal>
  </div>
</template>
