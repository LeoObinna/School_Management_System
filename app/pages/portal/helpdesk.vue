<script setup lang="ts">
/**
 * Family/staff helpdesk (Phase 4) — a parent, student or teacher opens a
 * complaint/request and follows the thread. The server scopes every read
 * to the caller's own tickets (`helpdesk.view`) and keeps internal staff
 * notes out of this view.
 */
import { helpdeskApi } from '~/services/helpdesk'
import { parentsApi } from '~/services/parents'
import { formatApiError } from '~/utils/errors'
import type {
  HelpdeskTicketDetail,
  HelpdeskTicketListItem,
  ParentChildSummary,
} from '~/shared/types'

definePageMeta({ layout: 'portal', permissions: ['helpdesk.view'] })

const loading = ref(true)
const error = ref<string | null>(null)
const notice = ref<string | null>(null)

const tickets = ref<HelpdeskTicketListItem[]>([])
const children = ref<ParentChildSummary[]>([])

const KIND_OPTIONS = [
  { label: 'Complaint', value: 'complaint' },
  { label: 'Support', value: 'support' },
  { label: 'Request', value: 'request' },
  { label: 'Enquiry', value: 'enquiry' },
]

const form = reactive({
  kind: 'complaint',
  subject: '',
  body: '',
  requesterStudentId: '',
})
const creating = ref(false)

async function loadTickets() {
  loading.value = true
  error.value = null
  try {
    const result = await helpdeskApi.list({ page: 1, perPage: 50 })
    tickets.value = result.data
  } catch (e) {
    error.value = formatApiError(e)
  } finally {
    loading.value = false
  }
}

async function loadChildren() {
  try {
    const result = await parentsApi.listMyChildren()
    children.value = result.data
  } catch {
    // Non-parent accounts have no linked children; the field stays hidden.
    children.value = []
  }
}

onMounted(async () => {
  await Promise.all([loadTickets(), loadChildren()])
})

async function submitTicket() {
  creating.value = true
  error.value = null
  notice.value = null
  try {
    await helpdeskApi.create({
      kind: form.kind as 'complaint' | 'support' | 'request' | 'enquiry',
      subject: form.subject.trim(),
      body: form.body.trim(),
      requesterStudentId: form.requesterStudentId || null,
    })
    notice.value = 'Your ticket has been logged. The office will reply here.'
    form.subject = ''
    form.body = ''
    form.requesterStudentId = ''
    await loadTickets()
  } catch (e) {
    error.value = formatApiError(e)
  } finally {
    creating.value = false
  }
}

// ---------------------------------------------------------------------------
// Thread
// ---------------------------------------------------------------------------

const detailOpen = ref(false)
const detail = ref<HelpdeskTicketDetail | null>(null)
const reply = ref('')
const replyBusy = ref(false)

async function openTicket(row: HelpdeskTicketListItem) {
  detailOpen.value = true
  detail.value = null
  reply.value = ''
  try {
    detail.value = await helpdeskApi.get(row.id)
  } catch (e) {
    error.value = formatApiError(e)
  }
}

async function sendReply() {
  if (!detail.value) return
  replyBusy.value = true
  error.value = null
  try {
    detail.value = await helpdeskApi.addMessage(detail.value.id, {
      body: reply.value.trim(),
    })
    reply.value = ''
    await loadTickets()
  } catch (e) {
    error.value = formatApiError(e)
  } finally {
    replyBusy.value = false
  }
}

const canReply = computed(
  () =>
    detail.value !== null &&
    detail.value.status !== 'closed' &&
    detail.value.status !== 'resolved',
)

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
</script>

<template>
  <div class="space-y-6">
    <VcsPageHeader
      title="Helpdesk"
      description="Log a complaint or ask the school office a question — replies appear in this thread."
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

    <VcsCard>
      <template #header>
        <VcsSectionHeader title="New ticket" />
      </template>
      <form class="grid gap-4 sm:grid-cols-2" @submit.prevent="submitTicket">
        <VcsSelect v-model="form.kind" label="Type" :options="KIND_OPTIONS" />
        <VcsSelect
          v-if="children.length > 0"
          v-model="form.requesterStudentId"
          label="About which child"
          :options="[
            { label: 'Not about one child', value: '' },
            ...children.map((c) => ({
              label: `${c.firstName} ${c.lastName} (${c.admissionNumber})`,
              value: c.studentId,
            })),
          ]"
        />
        <VcsInput
          v-model="form.subject"
          label="Subject"
          required
          maxlength="255"
          class="sm:col-span-2"
        />
        <div class="space-y-1.5 sm:col-span-2">
          <label for="helpdesk-body" class="block text-body-sm font-semibold text-text-primary">
            Details <span class="text-danger" aria-hidden="true">*</span>
          </label>
          <textarea
            id="helpdesk-body"
            v-model="form.body"
            required
            rows="4"
            maxlength="20000"
            class="w-full rounded-md border border-border-strong bg-surface px-3.5 py-2.5 text-body text-text-primary focus:border-brand-primary focus:outline-none focus:ring-2 focus:ring-brand-primary/25"
          />
        </div>
        <div class="sm:col-span-2 flex justify-end">
          <VcsButton
            type="submit"
            :disabled="creating || !form.subject.trim() || !form.body.trim()"
          >
            {{ creating ? 'Submitting…' : 'Submit ticket' }}
          </VcsButton>
        </div>
      </form>
    </VcsCard>

    <VcsCard v-if="loading" flush>
      <div class="p-6">
        <VcsLoadingState variant="rows" :count="3" label="Loading tickets" />
      </div>
    </VcsCard>
    <VcsCard v-else-if="tickets.length === 0" flush>
      <VcsEmptyState title="No tickets yet." />
    </VcsCard>
    <VcsTable v-else>
      <template #caption>My helpdesk tickets</template>
      <template #header>
        <tr>
          <th scope="col">Subject</th>
          <th scope="col">Type</th>
          <th scope="col">Status</th>
          <th scope="col">Updated</th>
          <th scope="col">Actions</th>
        </tr>
      </template>
      <tr v-for="row in tickets" :key="row.id">
        <td class="font-medium text-text-primary">{{ row.subject }}</td>
        <td class="capitalize text-text-secondary">{{ row.kind }}</td>
        <td><VcsStatusBadge :status="row.status" /></td>
        <td class="text-text-secondary">{{ fmtDate(row.updatedAt) }}</td>
        <td>
          <button class="text-brand-primary hover:underline" @click="openTicket(row)">
            Open
          </button>
        </td>
      </tr>
    </VcsTable>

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
        <div class="flex flex-wrap items-center justify-between gap-2">
          <p class="text-body-sm text-text-secondary">
            {{ detail.kind }} · opened {{ fmtDate(detail.createdAt) }}
          </p>
          <VcsStatusBadge :status="detail.status" />
        </div>

        <ul class="space-y-3">
          <li
            v-for="message in detail.messages"
            :key="message.id"
            class="rounded-md border border-border-default p-3"
          >
            <p class="text-caption text-text-muted">
              {{ message.authorName ?? 'School office' }} · {{ fmtDate(message.createdAt) }}
            </p>
            <p class="mt-1 whitespace-pre-line text-body-sm text-text-primary">
              {{ message.body }}
            </p>
          </li>
        </ul>

        <div v-if="canReply" class="space-y-2">
          <label for="helpdesk-reply" class="block text-body-sm font-semibold text-text-primary">
            Reply
          </label>
          <textarea
            id="helpdesk-reply"
            v-model="reply"
            rows="3"
            maxlength="20000"
            class="w-full rounded-md border border-border-strong bg-surface px-3.5 py-2.5 text-body text-text-primary focus:border-brand-primary focus:outline-none focus:ring-2 focus:ring-brand-primary/25"
          />
          <div class="flex justify-end">
            <VcsButton :disabled="replyBusy || !reply.trim()" @click="sendReply">
              {{ replyBusy ? 'Sending…' : 'Send reply' }}
            </VcsButton>
          </div>
        </div>
        <p v-else class="text-body-sm text-text-muted">
          This ticket is closed. Open a new ticket if you need more help.
        </p>
      </div>
    </VcsModal>
  </div>
</template>
