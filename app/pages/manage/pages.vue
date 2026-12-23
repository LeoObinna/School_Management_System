<script setup lang="ts">
/**
 * Website pages (Phase 8). Editor-managed public pages with a version
 * ledger: create/edit drafts, publish or schedule, unpublish, archive and
 * restore any earlier snapshot (restores always land back in draft).
 */
import { useAuthStore } from '~/stores/auth'
import { cmsApi } from '~/services/cms'
import { formatApiError } from '~/utils/errors'
import type {
  CmsPageListItem,
  CmsPageStatus,
  CmsPageVersion,
} from '~/shared/types'

definePageMeta({ layout: 'staff', permissions: ['cms.view'] })

const auth = useAuthStore()
const canManage = computed(() => auth.can('cms.manage'))
const canPublish = computed(() => auth.can('cms.publish'))

const loading = ref(false)
const loadError = ref<string | null>(null)
const notice = ref<string | null>(null)
const pages = ref<CmsPageListItem[]>([])

const page = ref(1)
const perPage = 20
const total = ref(0)
const lastPage = computed(() => Math.max(1, Math.ceil(total.value / perPage)))

const filters = reactive({
  search: '',
  status: '' as '' | CmsPageStatus,
})

const STATUS_LABELS: Record<CmsPageStatus, string> = {
  draft: 'Draft',
  scheduled: 'Scheduled',
  published: 'Published',
  archived: 'Archived',
}

async function loadAll() {
  loading.value = true
  loadError.value = null
  try {
    const result = await cmsApi.list({
      page: page.value,
      perPage,
      search: filters.search || undefined,
      status: filters.status || undefined,
    })
    pages.value = result.data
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
  () => filters.status,
  () => applyFilters(),
)

onMounted(() => {
  void loadAll()
})

function fmtDate(value: string | null): string {
  return value ? new Date(value).toLocaleDateString('en-NG') : '—'
}

/** Converts a UTC ISO instant to a datetime-local value in local time. */
function toLocalInput(iso: string): string {
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return ''
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`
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
  slug: '',
  summary: '',
  body: '',
  seoTitle: '',
  seoDescription: '',
  showInNav: false,
  navLabel: '',
  sortOrder: '',
})

function resetForm() {
  Object.assign(form, {
    title: '',
    slug: '',
    summary: '',
    body: '',
    seoTitle: '',
    seoDescription: '',
    showInNav: false,
    navLabel: '',
    sortOrder: '',
  })
}

function openCreate() {
  editingId.value = null
  resetForm()
  formError.value = null
  formModalOpen.value = true
}

function openEdit(row: CmsPageListItem) {
  editingId.value = row.id
  Object.assign(form, {
    title: row.title,
    slug: row.slug,
    summary: row.summary ?? '',
    body: row.body,
    seoTitle: row.seoTitle ?? '',
    seoDescription: row.seoDescription ?? '',
    showInNav: row.showInNav,
    navLabel: row.navLabel ?? '',
    sortOrder: String(row.sortOrder),
  })
  formError.value = null
  formModalOpen.value = true
}

async function submitForm() {
  formSaving.value = true
  formError.value = null
  const body = {
    title: form.title.trim(),
    slug: form.slug.trim() || undefined,
    summary: form.summary.trim() || null,
    body: form.body.trim(),
    seoTitle: form.seoTitle.trim() || null,
    seoDescription: form.seoDescription.trim() || null,
    showInNav: form.showInNav,
    navLabel: form.navLabel.trim() || null,
    sortOrder: Number(form.sortOrder) || 0,
  }
  try {
    if (editingId.value) {
      await cmsApi.update(editingId.value, body)
    } else {
      await cmsApi.create(body)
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
// Lifecycle actions
// ---------------------------------------------------------------------------

async function runAction(
  label: string,
  row: CmsPageListItem,
  action: () => Promise<unknown>,
) {
  if (!window.confirm(`${label} "${row.title}"?`)) return
  try {
    await action()
    notice.value = `${label} — "${row.title}".`
    await loadAll()
  } catch (e) {
    loadError.value = formatApiError(e)
  }
}

const publish = (row: CmsPageListItem) =>
  runAction('Published', row, () => cmsApi.publish(row.id))
const unpublish = (row: CmsPageListItem) =>
  runAction('Returned to draft', row, () => cmsApi.unpublish(row.id))
const archive = (row: CmsPageListItem) =>
  runAction('Archived', row, () => cmsApi.archive(row.id))
const remove = (row: CmsPageListItem) =>
  runAction('Deleted', row, () => cmsApi.del(row.id))

// ---------------------------------------------------------------------------
// Schedule modal
// ---------------------------------------------------------------------------

const scheduleOpen = ref(false)
const scheduleTarget = ref<CmsPageListItem | null>(null)
const scheduleAt = ref('')
const scheduleError = ref<string | null>(null)

function openSchedule(row: CmsPageListItem) {
  scheduleTarget.value = row
  scheduleAt.value = ''
  scheduleError.value = null
  scheduleOpen.value = true
}

async function submitSchedule() {
  const target = scheduleTarget.value
  if (!target) return
  scheduleError.value = null
  try {
    await cmsApi.schedule(target.id, {
      scheduledFor: new Date(scheduleAt.value).toISOString(),
    })
    scheduleOpen.value = false
    notice.value = `Scheduled — "${target.title}".`
    await loadAll()
  } catch (e) {
    scheduleError.value = formatApiError(e)
  }
}

// ---------------------------------------------------------------------------
// Version history
// ---------------------------------------------------------------------------

const versionsOpen = ref(false)
const versionsTarget = ref<CmsPageListItem | null>(null)
const versions = ref<CmsPageVersion[]>([])
const versionsLoading = ref(false)
const versionsError = ref<string | null>(null)

async function openVersions(row: CmsPageListItem) {
  versionsTarget.value = row
  versions.value = []
  versionsError.value = null
  versionsOpen.value = true
  versionsLoading.value = true
  try {
    const result = await cmsApi.versions(row.id)
    versions.value = result.data
  } catch (e) {
    versionsError.value = formatApiError(e)
  } finally {
    versionsLoading.value = false
  }
}

async function restore(version: CmsPageVersion) {
  const target = versionsTarget.value
  if (!target) return
  if (!window.confirm(`Restore "${target.title}" to version ${version.version}? The restored text returns as a draft.`)) {
    return
  }
  try {
    await cmsApi.restore(target.id, version.version)
    versionsOpen.value = false
    notice.value = `Restored — "${target.title}" to version ${version.version} (draft).`
    await loadAll()
  } catch (e) {
    versionsError.value = formatApiError(e)
  }
}
</script>

<template>
  <div class="space-y-6">
    <VcsPageHeader
      title="Website pages"
      description="Editor-managed public pages with full version history."
    >
      <template v-if="canManage" #actions>
        <VcsButton @click="openCreate">New page</VcsButton>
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

    <form class="flex flex-wrap items-end gap-3" @submit.prevent="applyFilters">
      <VcsInput
        v-model="filters.search"
        label="Search"
        type="search"
        placeholder="Search title or address…"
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
      <VcsButton type="submit" variant="secondary">Search</VcsButton>
    </form>

    <VcsCard v-if="loading" flush>
      <div class="p-6">
        <VcsLoadingState variant="rows" :count="3" label="Loading website pages" />
      </div>
    </VcsCard>
    <VcsCard v-else-if="pages.length === 0" flush>
      <VcsEmptyState title="No website pages found." />
    </VcsCard>
    <VcsTable v-else>
      <template #caption>Website pages</template>
      <template #header>
        <tr>
          <th scope="col">Page</th>
          <th scope="col">Status</th>
          <th scope="col">Version</th>
          <th scope="col">Updated</th>
          <th scope="col">Published</th>
          <th scope="col" class="text-right"><span class="sr-only">Actions</span></th>
        </tr>
      </template>
      <tr v-for="p in pages" :key="p.id">
        <td>
          <p class="font-medium text-text-primary">{{ p.title }}</p>
          <p class="mt-0.5 text-caption text-text-muted">/pages/{{ p.slug }}</p>
        </td>
        <td>
          <VcsStatusBadge :status="p.status" />
        </td>
        <td class="whitespace-nowrap text-text-secondary">v{{ p.version }}</td>
        <td class="whitespace-nowrap text-caption text-text-secondary">
          {{ fmtDate(p.updatedAt) }}
        </td>
        <td class="whitespace-nowrap text-caption text-text-secondary">
          <template v-if="p.status === 'scheduled' && p.scheduledFor">
            <span class="text-brand-primary">⏳ {{ fmtDate(p.scheduledFor) }}</span>
          </template>
          <template v-else>{{ fmtDate(p.publishedAt) }}</template>
        </td>
        <td class="text-right">
          <div class="flex flex-wrap justify-end gap-2">
            <VcsButton size="sm" variant="ghost" @click="openVersions(p)">
              Versions
            </VcsButton>
            <VcsButton
              v-if="canPublish && (p.status === 'draft' || p.status === 'scheduled')"
              size="sm"
              variant="ghost"
              @click="publish(p)"
            >
              Publish
            </VcsButton>
            <VcsButton
              v-if="canPublish && (p.status === 'draft' || p.status === 'scheduled')"
              size="sm"
              variant="ghost"
              @click="openSchedule(p)"
            >
              Schedule
            </VcsButton>
            <VcsButton
              v-if="canPublish && (p.status === 'published' || p.status === 'scheduled')"
              size="sm"
              variant="ghost"
              @click="unpublish(p)"
            >
              Unpublish
            </VcsButton>
            <VcsButton
              v-if="canPublish && p.status !== 'archived'"
              size="sm"
              variant="ghost"
              @click="archive(p)"
            >
              Archive
            </VcsButton>
            <VcsButton
              v-if="canManage"
              size="sm"
              variant="ghost"
              @click="openEdit(p)"
            >
              Edit
            </VcsButton>
            <VcsButton
              v-if="canManage && p.status === 'draft'"
              size="sm"
              variant="danger"
              @click="remove(p)"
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
      <span>{{ total }} page(s) · page {{ page }} of {{ lastPage }}</span>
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

    <!-- Create / edit page -->
    <VcsModal
      :open="formModalOpen"
      :title="editingId ? 'Edit page' : 'New page'"
      size="lg"
      @close="formModalOpen = false"
    >
      <form class="space-y-4" @submit.prevent="submitForm">
        <p v-if="formError" class="rounded-md bg-danger/10 p-3 text-body-sm text-danger">
          {{ formError }}
        </p>
        <div class="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <VcsInput v-model="form.title" label="Title" required :maxlength="255" />
          <VcsInput
            v-model="form.slug"
            label="Address"
            placeholder="auto from title"
            :maxlength="120"
          />
        </div>
        <VcsInput v-model="form.summary" label="Summary" :maxlength="500" />
        <div class="space-y-1.5">
          <label
            for="cms-body"
            class="block text-body-sm font-semibold text-text-primary"
          >
            Body
          </label>
          <textarea
            id="cms-body"
            v-model="form.body"
            rows="10"
            required
            maxlength="50000"
            class="w-full rounded-md border border-border-strong bg-surface px-3.5 py-2.5 text-body text-text-primary placeholder:text-text-muted focus:border-brand-primary focus:outline-none focus:ring-2 focus:ring-brand-primary/25"
          />
          <p class="text-caption text-text-muted">
            Plain text or Markdown. Blank lines separate paragraphs; raw HTML is never rendered.
          </p>
        </div>
        <div class="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <VcsInput v-model="form.seoTitle" label="SEO title" :maxlength="255" />
          <VcsInput
            v-model="form.seoDescription"
            label="SEO description"
            :maxlength="500"
          />
        </div>
        <div class="grid grid-cols-1 gap-4 sm:grid-cols-3">
          <VcsInput
            v-model="form.navLabel"
            label="Navigation label"
            :maxlength="100"
          />
          <VcsInput
            v-model="form.sortOrder"
            label="Navigation order"
            type="number"
          />
          <label class="mt-6 inline-flex items-center gap-2 text-body-sm text-text-secondary">
            <input v-model="form.showInNav" type="checkbox">
            Show in site footer
          </label>
        </div>
      </form>
      <template #footer>
        <VcsButton variant="secondary" @click="formModalOpen = false">Cancel</VcsButton>
        <VcsButton :loading="formSaving" @click="submitForm">
          {{ formSaving ? 'Saving…' : 'Save page' }}
        </VcsButton>
      </template>
    </VcsModal>

    <!-- Schedule -->
    <VcsModal
      :open="scheduleOpen"
      title="Schedule publication"
      size="md"
      @close="scheduleOpen = false"
    >
      <form class="space-y-4" @submit.prevent="submitSchedule">
        <p v-if="scheduleError" class="rounded-md bg-danger/10 p-3 text-body-sm text-danger">
          {{ scheduleError }}
        </p>
        <VcsInput
          v-model="scheduleAt"
          label="Publish at (local time)"
          type="datetime-local"
          required
        />
        <p class="text-caption text-text-muted">
          Published automatically by the 5-minute scheduled job at/after this time.
        </p>
      </form>
      <template #footer>
        <VcsButton variant="secondary" @click="scheduleOpen = false">Cancel</VcsButton>
        <VcsButton @click="submitSchedule">Schedule</VcsButton>
      </template>
    </VcsModal>

    <!-- Version history -->
    <VcsModal
      :open="versionsOpen"
      :title="`Version history — ${versionsTarget?.title ?? ''}`"
      size="lg"
      @close="versionsOpen = false"
    >
      <p v-if="versionsError" class="rounded-md bg-danger/10 p-3 text-body-sm text-danger">
        {{ versionsError }}
      </p>
      <VcsLoadingState v-if="versionsLoading" variant="rows" :count="3" label="Loading versions" />
      <VcsEmptyState
        v-else-if="versions.length === 0"
        title="No versions recorded yet."
      />
      <VcsTable v-else>
        <template #caption>Version history</template>
        <template #header>
          <tr>
            <th scope="col">Version</th>
            <th scope="col">Status</th>
            <th scope="col">Editor</th>
            <th scope="col">Created</th>
            <th scope="col" class="text-right"><span class="sr-only">Actions</span></th>
          </tr>
        </template>
        <tr v-for="v in versions" :key="v.id">
          <td class="whitespace-nowrap font-medium text-text-primary">
            v{{ v.version }}
          </td>
          <td><VcsStatusBadge :status="v.status" /></td>
          <td class="text-text-secondary">{{ v.createdByName ?? 'System' }}</td>
          <td class="whitespace-nowrap text-caption text-text-secondary">
            {{ fmtDate(v.createdAt) }}
          </td>
          <td class="text-right">
            <VcsButton
              v-if="canManage && versionsTarget && v.version !== versionsTarget.version"
              size="sm"
              variant="ghost"
              @click="restore(v)"
            >
              Restore
            </VcsButton>
          </td>
        </tr>
      </VcsTable>
      <template #footer>
        <VcsButton variant="secondary" @click="versionsOpen = false">Close</VcsButton>
      </template>
    </VcsModal>
  </div>
</template>
