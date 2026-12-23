<script setup lang="ts">
import { useAuthStore } from '~/stores/auth'
import { messagesApi } from '~/services/communication'
import { formatApiError } from '~/utils/errors'
import type { MessageListItem } from '~/shared/types'

definePageMeta({ layout: 'staff', permissions: ['messages.view'] })

const auth = useAuthStore()
const canSend = computed(() => auth.can('messages.send'))

// ---------------------------------------------------------------------------
// Inbox list
// ---------------------------------------------------------------------------

const loading = ref(false)
const loadError = ref<string | null>(null)
const notice = ref<string | null>(null)
const items = ref<MessageListItem[]>([])
const page = ref(1)
const perPage = 20
const total = ref(0)
const lastPage = computed(() => Math.max(1, Math.ceil(total.value / perPage)))

const readFilter = ref<'all' | 'unread' | 'read'>('all')

const DIRECTION_LABELS: Record<string, string> = {
  inbound: 'Inbox',
  outbound: 'Sent',
}

async function loadAll() {
  loading.value = true
  loadError.value = null
  try {
    const result = await messagesApi.list({
      page: page.value,
      perPage,
      isRead:
        readFilter.value === 'all' ? undefined : readFilter.value === 'read',
    })
    items.value = result.data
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

watch(readFilter, () => applyFilters())

onMounted(() => {
  void loadAll()
})

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function fmtDateTime(value: string | null): string {
  return value ? new Date(value).toLocaleString('en-NG') : '—'
}

async function markRead(id: string) {
  try {
    await messagesApi.markRead(id)
    await loadAll()
    if (selected.value?.id === id) {
      selected.value = await messagesApi.get(id)
    }
  } catch (e) {
    loadError.value = formatApiError(e)
  }
}

// ---------------------------------------------------------------------------
// Detail modal
// ---------------------------------------------------------------------------

const detailOpen = ref(false)
const detailLoading = ref(false)
const selected = ref<MessageListItem | null>(null)

async function openDetail(row: MessageListItem) {
  detailOpen.value = true
  detailLoading.value = true
  selected.value = null
  try {
    const detail = await messagesApi.get(row.id)
    selected.value = detail
    if (!detail.isRead && detail.direction === 'inbound') {
      void markRead(detail.id)
    }
  } catch (e) {
    loadError.value = formatApiError(e)
    detailOpen.value = false
  } finally {
    detailLoading.value = false
  }
}

// ---------------------------------------------------------------------------
// Compose modal
// ---------------------------------------------------------------------------

const composeOpen = ref(false)
const composeSaving = ref(false)
const composeError = ref<string | null>(null)
const composeForm = reactive({
  recipientEmail: '',
  subject: '',
  body: '',
})

function resetComposeForm() {
  Object.assign(composeForm, {
    recipientEmail: '',
    subject: '',
    body: '',
  })
}

function openCompose() {
  resetComposeForm()
  composeError.value = null
  composeOpen.value = true
}

async function submitCompose() {
  composeSaving.value = true
  composeError.value = null
  const body = {
    recipientEmail: composeForm.recipientEmail.trim(),
    subject: composeForm.subject.trim() || undefined,
    body: composeForm.body.trim(),
  }
  try {
    await messagesApi.send(body)
    notice.value = 'Message sent.'
    composeOpen.value = false
    await loadAll()
  } catch (e) {
    composeError.value = formatApiError(e)
  } finally {
    composeSaving.value = false
  }
}
</script>

<template>
  <div class="space-y-6">
    <VcsPageHeader
      title="Messages"
      description="Internal direct messages between users."
    >
      <template v-if="canSend" #actions>
        <VcsButton @click="openCompose">Compose</VcsButton>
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
    <div class="flex flex-wrap items-center gap-3">
      <label class="text-body-sm font-semibold text-text-primary" for="msg-read-filter">
        View
      </label>
      <select
        id="msg-read-filter"
        v-model="readFilter"
        class="h-11 rounded-md border border-border-strong bg-surface px-3.5 text-body text-text-primary focus:border-brand-primary focus:outline-none focus:ring-2 focus:ring-brand-primary/25"
      >
        <option value="all">All</option>
        <option value="unread">Unread</option>
        <option value="read">Read</option>
      </select>
    </div>

    <VcsCard v-if="loading" flush>
      <div class="p-6">
        <VcsLoadingState variant="rows" :count="4" label="Loading messages" />
      </div>
    </VcsCard>
    <VcsCard v-else-if="items.length === 0" flush>
      <VcsEmptyState title="No messages found." />
    </VcsCard>
    <VcsTable v-else>
      <template #caption>Messages</template>
      <template #header>
        <tr>
          <th scope="col">Subject</th>
          <th scope="col">Sender</th>
          <th scope="col">Direction</th>
          <th scope="col">Status</th>
          <th scope="col">Created</th>
          <th />
        </tr>
      </template>
      <tr v-for="m in items" :key="m.id">
        <td>
          <button
            class="font-medium text-brand-primary hover:underline"
            @click="openDetail(m)"
          >
            {{ m.subject || '(no subject)' }}
          </button>
        </td>
        <td class="whitespace-nowrap">
          <div class="text-text-secondary">{{ m.senderName || '—' }}</div>
          <div v-if="m.senderEmail" class="text-caption text-text-muted">
            {{ m.senderEmail }}
          </div>
        </td>
        <td>
          <VcsBadge
            :tone="m.direction === 'inbound' ? 'info' : 'neutral'"
            pill
          >
            {{ DIRECTION_LABELS[m.direction] }}
          </VcsBadge>
        </td>
        <td>
          <VcsStatusBadge :status="m.isRead ? 'read' : 'unread'" />
        </td>
        <td class="whitespace-nowrap text-caption text-text-muted">
          {{ fmtDateTime(m.createdAt) }}
        </td>
        <td class="text-right">
          <button
            v-if="!m.isRead && m.direction === 'inbound'"
            class="text-body-sm text-brand-primary hover:underline"
            @click="markRead(m.id)"
          >
            Mark read
          </button>
        </td>
      </tr>
    </VcsTable>

    <div
      v-if="total > 0"
      class="flex flex-wrap items-center justify-between gap-3 text-body-sm text-text-secondary"
    >
      <span>{{ total }} message(s) · page {{ page }} of {{ lastPage }}</span>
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

    <!-- Detail -->
    <VcsModal
      :open="detailOpen"
      :title="selected ? selected.subject || '(no subject)' : 'Message'"
      size="lg"
      @close="detailOpen = false"
    >
      <p v-if="detailLoading" class="text-body-sm text-text-muted">Loading…</p>
      <div v-else-if="selected" class="space-y-4">
        <div class="grid grid-cols-1 gap-4 text-body-sm sm:grid-cols-2">
          <div>
            <p class="text-caption font-semibold uppercase tracking-wide text-text-muted">
              From
            </p>
            <p class="text-text-primary">{{ selected.senderName || '—' }}</p>
            <p v-if="selected.senderEmail" class="text-caption text-text-muted">
              {{ selected.senderEmail }}
            </p>
          </div>
          <div>
            <p class="text-caption font-semibold uppercase tracking-wide text-text-muted">
              Direction
            </p>
            <VcsBadge
              :tone="selected.direction === 'inbound' ? 'info' : 'neutral'"
              pill
            >
              {{ DIRECTION_LABELS[selected.direction] }}
            </VcsBadge>
          </div>
        </div>
        <div class="whitespace-pre-wrap rounded-md bg-surface-subtle p-4 text-body-sm text-text-secondary">
          {{ selected.body }}
        </div>
        <div class="flex items-center justify-between text-caption text-text-muted">
          <span>{{ fmtDateTime(selected.createdAt) }}</span>
          <VcsButton
            v-if="!selected.isRead && selected.direction === 'inbound'"
            size="sm"
            variant="secondary"
            @click="markRead(selected.id)"
          >
            Mark read
          </VcsButton>
        </div>
      </div>
    </VcsModal>

    <!-- Compose -->
    <VcsModal
      :open="composeOpen"
      title="New message"
      @close="composeOpen = false"
    >
      <form class="space-y-4" @submit.prevent="submitCompose">
        <p v-if="composeError" class="rounded-md bg-danger/10 p-3 text-body-sm text-danger">
          {{ composeError }}
        </p>
        <VcsInput
          v-model="composeForm.recipientEmail"
          label="Recipient email"
          type="email"
          required
          :maxlength="255"
          placeholder="recipient@school.com"
        />
        <VcsInput
          v-model="composeForm.subject"
          label="Subject"
          :maxlength="255"
        />
        <label class="block space-y-1.5">
          <span class="block text-body-sm font-semibold text-text-primary">Message *</span>
          <textarea
            v-model="composeForm.body"
            required
            rows="6"
            maxlength="20000"
            class="w-full rounded-md border border-border-strong bg-surface px-3.5 py-3 text-body text-text-primary focus:border-brand-primary focus:outline-none focus:ring-2 focus:ring-brand-primary/25"
          />
        </label>
        <div class="flex justify-end gap-2 pt-2">
          <VcsButton
            type="button"
            variant="secondary"
            @click="composeOpen = false"
          >
            Cancel
          </VcsButton>
          <VcsButton type="submit" :loading="composeSaving">
            {{ composeSaving ? 'Sending…' : 'Send message' }}
          </VcsButton>
        </div>
      </form>
    </VcsModal>
  </div>
</template>
