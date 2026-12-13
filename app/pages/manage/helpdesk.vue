<script setup lang="ts">
/**
 * Staff helpdesk inbox (Phase 4) — managers triage complaints/support
 * tickets: change priority/status, reply publicly or add an internal
 * note. Internal notes are filtered out of the requester's portal by the
 * server; this page is the only place they appear.
 */
import { helpdeskApi } from '~/services/helpdesk'
import { formatApiError } from '~/utils/errors'
import type {
  HelpdeskPriority,
  HelpdeskStatus,
  HelpdeskTicketDetail,
  HelpdeskTicketListItem,
} from '~/shared/types'

definePageMeta({ layout: 'staff', permissions: ['helpdesk.manage'] })

const loading = ref(false)
const error = ref<string | null>(null)
const notice = ref<string | null>(null)
const tickets = ref<HelpdeskTicketListItem[]>([])

const page = ref(1)
const perPage = 20
const total = ref(0)
const lastPage = computed(() => Math.max(1, Math.ceil(total.value / perPage)))

const STATUS_OPTIONS = [
  { label: 'Open', value: 'open' },
  { label: 'In progress', value: 'in_progress' },
  { label: 'Awaiting requester', value: 'awaiting_requester' },
  { label: 'Resolved', value: 'resolved' },
  { label: 'Closed', value: 'closed' },
]

const PRIORITY_OPTIONS = [
  { label: 'Low', value: 'low' },
  { label: 'Normal', value: 'normal' },
  { label: 'High', value: 'high' },
  { label: 'Urgent', value: 'urgent' },
]

const statusFilter = ref<'' | HelpdeskStatus>('')
const priorityFilter = ref<'' | HelpdeskPriority>('')

async function loadAll() {
  loading.value = true
  error.value = null
  try {
    const result = await helpdeskApi.list({
      page: page.value,
      perPage,
      status: statusFilter.value || undefined,
      priority: priorityFilter.value || undefined,
    })
    tickets.value = result.data
    total.value = result.meta.total
  } catch (e) {
    error.value = formatApiError(e)
  } finally {
    loading.value = false
  }
}

watch([statusFilter, priorityFilter], () => {
  page.value = 1
  void loadAll()
})

onMounted(() => {
  void loadAll()
})

function fmtDate(value: string): string {
  const d = new Date(value)
  return Number.isNaN(d.getTime())
    ? value
    : d.toLocaleDateString('en-NG', {
        day: 'numeric',
        month: 'short',
        hour: '2-digit',
        minute: '2-digit',
      })
}

// ---------------------------------------------------------------------------
// Detail + triage
// ---------------------------------------------------------------------------

const detailOpen = ref(false)
const detail = ref<HelpdeskTicketDetail | null>(null)
const busy = ref(false)
const reply = ref('')
const replyInternal = ref(false)

const triageStatus = ref<HelpdeskStatus>('open')
const triagePriority = ref<HelpdeskPriority>('normal')

async function openTicket(row: HelpdeskTicketListItem) {
  detailOpen.value = true
  detail.value = null
  reply.value = ''
  replyInternal.value = false
  error.value = null
  try {
    const loaded = await helpdeskApi.get(row.id)
    detail.value = loaded
    triageStatus.value = loaded.status
    triagePriority.value = loaded.priority
  } catch (e) {
    error.value = formatApiError(e)
  }
}

async function saveTriage() {
  if (!detail.value) return
  busy.value = true
  error.value = null
  try {
    detail.value = await helpdeskApi.update(detail.value.id, {
      status: triageStatus.value,
      priority: triagePriority.value,
    })
    notice.value = 'Ticket updated.'
    await loadAll()
  } catch (e) {
    error.value = formatApiError(e)
  } finally {
    busy.value = false
  }
}

async function sendReply() {
  if (!detail.value) return
  busy.value = true
  error.value = null
  try {
    detail.value = await helpdeskApi.addMessage(detail.value.id, {
      body: reply.value.trim(),
      isInternal: replyInternal.value,
    })
    reply.value = ''
    await loadAll()
  } catch (e) {
    error.value = formatApiError(e)
  } finally {
    busy.value = false
  }
}
</script>

<template>
  <div class="space-y-6">
    <VcsPageHeader
      title="Helpdesk"
      description="Complaints and support tickets raised by parents, students and staff."
    />

    <p
      v-if="notice"
      class="rounded-md bg-success/10 p-3 text-body-sm text-success"
      @click="notice = null"
    >
      {{ notice }}
    </p>
    <p v-if="error" class="rounded-md bg-danger/10 p-3 text-body-sm text-danger">
      {{ error }}
    </p>

    <div class="flex flex-wrap gap-3">
      <VcsSelect
        v-model="statusFilter"
        label="Status"
        :options="[
          { label: 'All statuses', value: '' },
          ...STATUS_OPTIONS,
        ]"
        class="w-full sm:w-56"
      />
      <VcsSelect
        v-model="priorityFilter"
        label="Priority"
        :options="[
          { label: 'All priorities', value: '' },
          ...PRIORITY_OPTIONS,
        ]"
        class="w-full sm:w-56"
      />
    </div>

    <VcsCard v-if="loading" flush>
      <div class="p-6">
        <VcsLoadingState variant="rows" :count="3" label="Loading tickets" />
      </div>
    </VcsCard>
    <VcsCard v-else-if="tickets.length === 0" flush>
      <VcsEmptyState title="No tickets found." />
    </VcsCard>
    <VcsTable v-else>
      <template #caption>Helpdesk tickets</template>
      <template #header>
        <tr>
          <th scope="col">Requester</th>
          <th scope="col">Subject</th>
          <th scope="col">Type</th>
          <th scope="col">Priority</th>
          <th scope="col">Status</th>
          <th scope="col">Updated</th>
          <th scope="col">Actions</th>
        </tr>
      </template>
      <tr v-for="row in tickets" :key="row.id">
        <td>
          <p class="font-medium text-text-primary">{{ row.requesterName ?? '—' }}</p>
          <p class="text-caption text-text-muted">{{ row.requesterEmail ?? '' }}</p>
        </td>
        <td class="max-w-xs truncate">{{ row.subject }}</td>
        <td class="capitalize text-text-secondary">{{ row.kind }}</td>
        <td class="capitalize text-text-secondary">{{ row.priority }}</td>
        <td><VcsStatusBadge :status="row.status" /></td>
        <td class="text-text-secondary">{{ fmtDate(row.updatedAt) }}</td>
        <td>
          <button class="text-brand-primary hover:underline" @click="openTicket(row)">
            Open
          </button>
        </td>
      </tr>
    </VcsTable>

    <div
      v-if="total > perPage"
      class="flex items-center justify-between text-body-sm text-text-secondary"
    >
      <p>Page {{ page }} of {{ lastPage }} ({{ total }} tickets)</p>
      <div class="flex gap-2">
        <VcsButton size="sm" variant="secondary" :disabled="page <= 1" @click="page--; loadAll()">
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

    <VcsModal
      :open="detailOpen"
      :title="detail?.subject ?? 'Ticket'"
      size="lg"
      @close="detailOpen = false"
    >
      <div v-if="!detail" class="p-4">
        <VcsLoadingState variant="rows" :count="2" label="Loading ticket" />
      </div>
      <div v-else class="space-y-4">
        <div class="grid gap-3 sm:grid-cols-2">
          <VcsSelect v-model="triageStatus" label="Status" :options="STATUS_OPTIONS" />
          <VcsSelect v-model="triagePriority" label="Priority" :options="PRIORITY_OPTIONS" />
        </div>
        <div class="flex justify-end">
          <VcsButton :disabled="busy" @click="saveTriage">Save triage</VcsButton>
        </div>

        <ul class="space-y-3">
          <li
            v-for="message in detail.messages"
            :key="message.id"
            class="rounded-md border p-3"
            :class="message.isInternal
              ? 'border-warning/40 bg-warning/5'
              : 'border-border-default'"
          >
            <p class="text-caption text-text-muted">
              {{ message.authorName ?? 'System' }} · {{ fmtDate(message.createdAt) }}
              <span v-if="message.isInternal" class="font-semibold text-warning">
                · Internal note
              </span>
            </p>
            <p class="mt-1 whitespace-pre-line text-body-sm text-text-primary">
              {{ message.body }}
            </p>
          </li>
        </ul>

        <div class="space-y-2">
          <label for="helpdesk-staff-reply" class="block text-body-sm font-semibold text-text-primary">
            Reply
          </label>
          <textarea
            id="helpdesk-staff-reply"
            v-model="reply"
            rows="3"
            maxlength="20000"
            class="w-full rounded-md border border-border-strong bg-surface px-3.5 py-2.5 text-body text-text-primary focus:border-brand-primary focus:outline-none focus:ring-2 focus:ring-brand-primary/25"
          />
          <div class="flex flex-wrap items-center justify-between gap-2">
            <label class="inline-flex items-center gap-2 text-body-sm text-text-secondary">
              <input v-model="replyInternal" type="checkbox">
              Internal note (not shown to the requester)
            </label>
            <VcsButton :disabled="busy || !reply.trim()" @click="sendReply">
              {{ busy ? 'Sending…' : 'Send' }}
            </VcsButton>
          </div>
        </div>
      </div>
    </VcsModal>
  </div>
</template>
