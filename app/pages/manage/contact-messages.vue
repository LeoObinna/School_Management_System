<script setup lang="ts">
/**
 * Staff contact inbox (Phase 18C) — triage for public contact-form
 * submissions. List with status filter, detail modal, mark read /
 * archive (audited server-side).
 */
import { contactMessagesApi } from '~/services/contact-messages'
import { formatApiError } from '~/utils/errors'
import type { ContactMessage, ContactMessageStatus } from '~/shared/types'

definePageMeta({ layout: 'staff', permissions: ['contact_messages.view'] })

const loading = ref(false)
const loadError = ref<string | null>(null)
const notice = ref<string | null>(null)
const messages = ref<ContactMessage[]>([])

const page = ref(1)
const perPage = 20
const total = ref(0)
const lastPage = computed(() => Math.max(1, Math.ceil(total.value / perPage)))

const statusFilter = ref<'' | ContactMessageStatus>('')

const STATUS_LABELS: Record<ContactMessageStatus, string> = {
  new: 'New',
  read: 'Read',
  archived: 'Archived',
}

async function loadAll() {
  loading.value = true
  loadError.value = null
  try {
    const result = await contactMessagesApi.list({
      page: page.value,
      perPage,
      status: statusFilter.value || undefined,
    })
    messages.value = result.data
    total.value = result.meta.total
  } catch (e) {
    loadError.value = formatApiError(e)
  } finally {
    loading.value = false
  }
}

watch(statusFilter, () => {
  page.value = 1
  void loadAll()
})

onMounted(() => {
  void loadAll()
})

function fmtDate(value: string | null): string {
  if (!value) return '—'
  const d = new Date(value)
  return Number.isNaN(d.getTime()) ? '—' : d.toLocaleString('en-NG')
}

// ---------------------------------------------------------------------------
// Detail modal + status actions
// ---------------------------------------------------------------------------

const detailOpen = ref(false)
const detail = ref<ContactMessage | null>(null)
const actionBusy = ref(false)

async function openDetail(row: ContactMessage) {
  detail.value = row
  detailOpen.value = true
  // Opening a new message marks it read.
  if (row.status === 'new') {
    await setStatus(row, 'read', { silent: true })
  }
}

async function setStatus(
  row: ContactMessage,
  status: 'read' | 'archived',
  options: { silent?: boolean } = {},
) {
  actionBusy.value = true
  loadError.value = null
  try {
    await contactMessagesApi.updateStatus(row.id, { status })
    if (!options.silent) {
      notice.value =
        status === 'read'
          ? `Marked message from ${row.name} as read.`
          : `Archived message from ${row.name}.`
    }
    if (detail.value?.id === row.id) detail.value = { ...detail.value, status }
    await loadAll()
  } catch (e) {
    loadError.value = formatApiError(e)
  } finally {
    actionBusy.value = false
  }
}
</script>

<template>
  <div class="space-y-6">
    <VcsPageHeader
      title="Contact messages"
      description="Messages sent through the public website contact form."
    />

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

    <!-- Status filter -->
    <div class="flex flex-wrap gap-3">
      <VcsSelect
        v-model="statusFilter"
        label="Filter by status"
        :options="[
          { label: 'All statuses', value: '' },
          ...Object.entries(STATUS_LABELS).map(([value, label]) => ({ label, value })),
        ]"
        class="w-full sm:w-56"
      />
    </div>

    <VcsCard v-if="loading" flush>
      <div class="p-6">
        <VcsLoadingState variant="rows" :count="3" label="Loading contact messages" />
      </div>
    </VcsCard>
    <VcsCard v-else-if="messages.length === 0" flush>
      <VcsEmptyState title="No contact messages found." />
    </VcsCard>
    <VcsTable v-else>
      <template #caption>Contact messages</template>
      <template #header>
        <tr>
          <th scope="col">From</th>
          <th scope="col">Subject</th>
          <th scope="col">Topic</th>
          <th scope="col">Status</th>
          <th scope="col">Received</th>
          <th scope="col">Actions</th>
        </tr>
      </template>
      <tr v-for="row in messages" :key="row.id">
        <td>
          <p class="font-medium text-text-primary">{{ row.name }}</p>
          <p class="text-caption text-text-muted">{{ row.email }}</p>
        </td>
        <td class="max-w-xs truncate">{{ row.subject }}</td>
        <td class="text-text-secondary">{{ row.department || '—' }}</td>
        <td><VcsStatusBadge :status="row.status" /></td>
        <td class="text-text-secondary">{{ fmtDate(row.createdAt) }}</td>
        <td>
          <div class="flex flex-wrap items-center gap-2">
            <button class="text-brand-primary hover:underline" @click="openDetail(row)">
              View
            </button>
            <button
              v-if="row.status !== 'archived'"
              class="text-text-secondary hover:text-text-primary"
              :disabled="actionBusy"
              @click="setStatus(row, 'archived')"
            >
              Archive
            </button>
          </div>
        </td>
      </tr>
    </VcsTable>

    <!-- Pagination -->
    <div
      v-if="total > perPage"
      class="flex items-center justify-between text-body-sm text-text-secondary"
    >
      <p>Page {{ page }} of {{ lastPage }} ({{ total }} messages)</p>
      <div class="flex gap-2">
        <VcsButton
          size="sm"
          variant="secondary"
          :disabled="page <= 1"
          @click="page--; loadAll()"
        >
          Previous
        </VcsButton>
        <VcsButton
          size="sm"
          variant="secondary"
          :disabled="page >= lastPage"
          @click="page++; loadAll()"
        >
          Next
        </VcsButton>
      </div>
    </div>

    <!-- Detail modal -->
    <VcsModal
      :open="detailOpen && !!detail"
      :title="detail?.subject"
      size="lg"
      @close="detailOpen = false"
    >
      <div v-if="detail" class="space-y-4">
        <div class="flex flex-wrap items-start justify-between gap-3">
          <div>
            <p class="text-body-sm text-text-secondary">
              From {{ detail.name }} &lt;{{ detail.email }}&gt;
              <span v-if="detail.phone"> · {{ detail.phone }}</span>
              <span v-if="detail.department"> · {{ detail.department }}</span>
            </p>
            <p class="mt-0.5 text-caption text-text-muted">
              Received {{ fmtDate(detail.createdAt) }}
            </p>
          </div>
          <VcsStatusBadge :status="detail.status" />
        </div>

        <p class="whitespace-pre-line text-body-sm text-text-primary">
          {{ detail.body }}
        </p>

        <div class="flex flex-wrap items-center justify-end gap-2">
          <VcsButton
            v-if="detail.status === 'archived'"
            variant="secondary"
            :disabled="actionBusy"
            @click="setStatus(detail, 'read')"
          >
            Reopen
          </VcsButton>
          <VcsButton
            v-else
            variant="secondary"
            :disabled="actionBusy"
            @click="setStatus(detail, 'archived')"
          >
            Archive
          </VcsButton>
          <VcsButton :href="`mailto:${detail.email}?subject=Re: ${detail.subject}`">
            Reply by email
          </VcsButton>
          <VcsButton variant="secondary" @click="detailOpen = false">
            Close
          </VcsButton>
        </div>
      </div>
    </VcsModal>
  </div>
</template>
