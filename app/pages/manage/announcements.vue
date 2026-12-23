<script setup lang="ts">
import { useAuthStore } from '~/stores/auth'
import { announcementsApi } from '~/services/communication'
import { academicsApi } from '~/services/academics'
import { formatApiError } from '~/utils/errors'
import type {
  AnnouncementListItem,
  AnnouncementStatus,
  Audience,
  SchoolClass,
} from '~/shared/types'

definePageMeta({ layout: 'staff', permissions: ['announcements.view'] })

const auth = useAuthStore()
const canCreate = computed(() => auth.can('announcements.create'))
const canUpdate = computed(() => auth.can('announcements.update'))
const canPublish = computed(() => auth.can('announcements.publish'))

// ---------------------------------------------------------------------------
// List + filters
// ---------------------------------------------------------------------------

const loading = ref(false)
const loadError = ref<string | null>(null)
const notice = ref<string | null>(null)
const announcements = ref<AnnouncementListItem[]>([])

const page = ref(1)
const perPage = 20
const total = ref(0)
const lastPage = computed(() => Math.max(1, Math.ceil(total.value / perPage)))

const filters = reactive({
  search: '',
  status: '' as '' | AnnouncementStatus,
  audience: '' as '' | Audience,
})

const STATUS_LABELS: Record<AnnouncementStatus, string> = {
  draft: 'Draft',
  scheduled: 'Scheduled',
  published: 'Published',
  archived: 'Archived',
}

const AUDIENCE_LABELS: Record<Audience, string> = {
  all: 'All',
  staff: 'Staff',
  teachers: 'Teachers',
  students: 'Students',
  parents: 'Parents',
  admins: 'Admins',
}

async function loadAll() {
  loading.value = true
  loadError.value = null
  try {
    const result = await announcementsApi.list({
      page: page.value,
      perPage,
      search: filters.search || undefined,
      status: filters.status || undefined,
      audience: filters.audience || undefined,
    })
    announcements.value = result.data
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
  void loadClasses()
})

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function fmtDate(value: string | null): string {
  return value ? new Date(value).toLocaleDateString('en-NG') : '—'
}

// ---------------------------------------------------------------------------
// Create / edit modal
// ---------------------------------------------------------------------------

const formModalOpen = ref(false)
const editingId = ref<string | null>(null)
const formSaving = ref(false)
const formError = ref<string | null>(null)
const form = reactive({
  title: '',
  body: '',
  audience: 'all' as Audience,
  status: 'draft' as AnnouncementStatus,
  // datetime-local value (browser local zone); sent as UTC ISO.
  scheduledFor: '',
  // Phase 4 typed targeting: one class, or website-only (public).
  targetClassId: '',
  publicOnly: false,
})

const classes = ref<SchoolClass[]>([])

async function loadClasses() {
  try {
    const result = await academicsApi.listClasses({ perPage: 100 })
    classes.value = result.data
  } catch {
    classes.value = []
  }
}

/** Converts a UTC ISO instant to a datetime-local value in local time. */
function toLocalInput(iso: string): string {
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return ''
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`
}

function resetForm() {
  Object.assign(form, {
    title: '',
    body: '',
    audience: 'all',
    status: 'draft',
    scheduledFor: '',
    targetClassId: '',
    publicOnly: false,
  })
}

function openCreate() {
  editingId.value = null
  resetForm()
  formError.value = null
  formModalOpen.value = true
}

function openEdit(row: AnnouncementListItem) {
  editingId.value = row.id
  const targets = row.targets ?? []
  Object.assign(form, {
    title: row.title,
    body: row.body ?? '',
    audience: row.audience,
    status: row.status,
    scheduledFor: row.scheduledFor ? toLocalInput(row.scheduledFor) : '',
    targetClassId:
      targets.find((t) => t.targetType === 'class')?.targetId ?? '',
    publicOnly: targets.some((t) => t.targetType === 'public'),
  })
  formError.value = null
  formModalOpen.value = true
}

async function submitForm() {
  formSaving.value = true
  formError.value = null
  const targets = form.publicOnly
    ? [{ targetType: 'public' as const }]
    : form.targetClassId
      ? [
          {
            targetType: 'class' as const,
            targetId: form.targetClassId,
          },
        ]
      : []
  const body = {
    title: form.title.trim(),
    body: form.body.trim() || null,
    audience: form.audience,
    status: form.status,
    targets,
    ...(form.status === 'scheduled' && form.scheduledFor
      ? { scheduledFor: new Date(form.scheduledFor).toISOString() }
      : {}),
  }
  try {
    if (editingId.value) {
      await announcementsApi.update(editingId.value, body)
    } else {
      await announcementsApi.create(body)
    }
    formModalOpen.value = false
    await loadAll()
  } catch (e) {
    formError.value = formatApiError(e)
  } finally {
    formSaving.value = false
  }
}

// ---------------------------------------------------------------------------
// Actions: publish / archive / delete
// ---------------------------------------------------------------------------

async function publishAnnouncement(row: AnnouncementListItem) {
  if (!window.confirm(`Publish "${row.title}"? Notifications will be sent to the audience.`)) {
    return
  }
  try {
    const result = await announcementsApi.publish(row.id)
    notice.value = `Published — ${result.notified} notification${result.notified === 1 ? '' : 's'} sent`
    await loadAll()
  } catch (e) {
    loadError.value = formatApiError(e)
  }
}

async function archiveAnnouncement(row: AnnouncementListItem) {
  if (!window.confirm(`Archive "${row.title}"?`)) return
  try {
    await announcementsApi.archive(row.id)
    notice.value = `Archived "${row.title}".`
    await loadAll()
  } catch (e) {
    loadError.value = formatApiError(e)
  }
}

async function deleteAnnouncement(row: AnnouncementListItem) {
  if (!window.confirm(`Delete "${row.title}"? This cannot be undone.`)) return
  try {
    await announcementsApi.del(row.id)
    notice.value = `Deleted "${row.title}".`
    await loadAll()
  } catch (e) {
    loadError.value = formatApiError(e)
  }
}
</script>

<template>
  <div class="space-y-6">
    <VcsPageHeader
      title="Announcements"
      description="Broadcast updates to staff, teachers, students and parents."
    >
      <template v-if="canCreate" #actions>
        <VcsButton @click="openCreate">New announcement</VcsButton>
      </template>
    </VcsPageHeader>

    <p
      v-if="notice"
      class="rounded-md bg-success/10 p-3 text-body-sm text-success"
      @click="notice = null"
    >
      {{ notice }}
    </p>
    <p v-if="loadError" class="rounded-md bg-danger/10 p-3 text-body-sm text-danger">
      {{ loadError }}
    </p>

    <!-- Filters -->
    <form class="flex flex-wrap items-end gap-3" @submit.prevent="applyFilters">
      <VcsInput
        v-model="filters.search"
        label="Search"
        type="search"
        placeholder="Search title, body, author…"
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
        <VcsLoadingState variant="rows" :count="3" label="Loading announcements" />
      </div>
    </VcsCard>
    <VcsCard v-else-if="announcements.length === 0" flush>
      <VcsEmptyState title="No announcements found." />
    </VcsCard>
    <VcsTable v-else>
      <template #caption>Announcements</template>
      <template #header>
        <tr>
          <th scope="col">Title</th>
          <th scope="col">Audience</th>
          <th scope="col">Status</th>
          <th scope="col">Author</th>
          <th scope="col">Published</th>
          <th scope="col">Created</th>
          <th scope="col" class="text-right"><span class="sr-only">Actions</span></th>
        </tr>
      </template>
      <tr v-for="a in announcements" :key="a.id">
        <td>
          <p class="font-medium text-text-primary">{{ a.title }}</p>
          <p v-if="a.body" class="mt-0.5 line-clamp-1 text-caption text-text-muted">
            {{ a.body }}
          </p>
        </td>
        <td class="whitespace-nowrap text-text-secondary">
          {{ AUDIENCE_LABELS[a.audience] }}
        </td>
        <td>
          <VcsStatusBadge :status="a.status" />
        </td>
        <td class="whitespace-nowrap text-text-secondary">
          {{ a.authorName ?? '—' }}
        </td>
        <td class="whitespace-nowrap text-caption text-text-secondary">
          <template v-if="a.status === 'scheduled' && a.scheduledFor">
            <span class="text-brand-primary">⏳ {{ fmtDate(a.scheduledFor) }}</span>
          </template>
          <template v-else>{{ fmtDate(a.publishedAt) }}</template>
        </td>
        <td class="whitespace-nowrap text-caption text-text-secondary">
          {{ fmtDate(a.createdAt) }}
        </td>
        <td class="text-right">
          <div class="flex flex-wrap justify-end gap-2">
            <VcsButton
              v-if="canPublish && (a.status === 'draft' || a.status === 'scheduled')"
              size="sm"
              variant="ghost"
              @click="publishAnnouncement(a)"
            >
              Publish
            </VcsButton>
            <VcsButton
              v-if="canPublish && a.status === 'published'"
              size="sm"
              variant="ghost"
              @click="archiveAnnouncement(a)"
            >
              Archive
            </VcsButton>
            <VcsButton
              v-if="canUpdate && (a.status === 'draft' || a.status === 'scheduled')"
              size="sm"
              variant="ghost"
              @click="openEdit(a)"
            >
              Edit
            </VcsButton>
            <VcsButton
              v-if="canUpdate && a.status === 'draft'"
              size="sm"
              variant="danger"
              @click="deleteAnnouncement(a)"
            >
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
      <span>{{ total }} announcement(s) · page {{ page }} of {{ lastPage }}</span>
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

    <!-- Create / edit announcement -->
    <VcsModal
      :open="formModalOpen"
      :title="editingId ? 'Edit announcement' : 'New announcement'"
      size="lg"
      @close="formModalOpen = false"
    >
      <form class="space-y-4" @submit.prevent="submitForm">
        <p v-if="formError" class="rounded-md bg-danger/10 p-3 text-body-sm text-danger">
          {{ formError }}
        </p>
        <VcsInput
          v-model="form.title"
          label="Title"
          required
          :maxlength="255"
        />
        <div class="space-y-1.5">
          <label
            for="announcement-body"
            class="block text-body-sm font-semibold text-text-primary"
          >
            Body
          </label>
          <textarea
            id="announcement-body"
            v-model="form.body"
            rows="6"
            maxlength="20000"
            class="w-full rounded-md border border-border-strong bg-surface px-3.5 py-2.5 text-body text-text-primary placeholder:text-text-muted focus:border-brand-primary focus:outline-none focus:ring-2 focus:ring-brand-primary/25"
          />
        </div>
        <div class="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <VcsSelect
            v-model="form.audience"
            label="Audience"
            :options="
              Object.entries(AUDIENCE_LABELS).map(([value, label]) => ({ label, value }))
            "
          />
          <VcsSelect
            v-model="form.status"
            label="Status"
            :options="
              Object.entries(STATUS_LABELS).map(([value, label]) => ({ label, value }))
            "
          />
        </div>
        <div class="grid gap-4 sm:grid-cols-2">
          <VcsSelect
            v-model="form.targetClassId"
            label="Limit to one class (optional)"
            :options="[
              { label: 'No class limit', value: '' },
              ...classes.map((c) => ({ label: c.name, value: c.id })),
            ]"
          />
          <label class="mt-6 inline-flex items-center gap-2 text-body-sm text-text-secondary">
            <input v-model="form.publicOnly" type="checkbox">
            Website only (no portal notifications)
          </label>
        </div>
        <div v-if="form.status === 'scheduled'" class="space-y-1.5">
          <VcsInput
            v-model="form.scheduledFor"
            label="Publish at (local time)"
            type="datetime-local"
            required
            class="sm:w-72"
          />
          <p class="text-caption text-text-muted">
            Published automatically by the 5-minute scheduled job at/after this time.
          </p>
        </div>
      </form>
      <template #footer>
        <VcsButton variant="secondary" @click="formModalOpen = false">Cancel</VcsButton>
        <VcsButton :loading="formSaving" @click="submitForm">
          {{ formSaving ? 'Saving…' : 'Save announcement' }}
        </VcsButton>
      </template>
    </VcsModal>
  </div>
</template>
