<script setup lang="ts">
/**
 * Shared notification inbox + delivery preferences. Used by the staff
 * shell (/notifications) and the parent portal
 * (/portal/parent/notifications) so both roles get the same behaviour.
 */
import { notificationsApi } from '~/services/communication'
import { formatApiError } from '~/utils/errors'
import type { NotificationListItem, NotificationPreferences } from '~/shared/types'

const loading = ref(false)
const loadError = ref<string | null>(null)
const notice = ref<string | null>(null)
const items = ref<NotificationListItem[]>([])
const page = ref(1)
const perPage = ref(20)
const total = ref(0)
const lastPage = ref(1)
const statusFilter = ref<'unread' | 'read' | undefined>(undefined)

async function load() {
  loading.value = true
  loadError.value = null
  try {
    const result = await notificationsApi.list({
      page: page.value,
      perPage: perPage.value,
      status: statusFilter.value,
    })
    items.value = result.data
    total.value = result.meta.total
    lastPage.value = result.meta.lastPage
  } catch (e) {
    loadError.value = formatApiError(e)
  } finally {
    loading.value = false
  }
}

async function markRead(id: string) {
  try {
    await notificationsApi.markRead(id)
    await load()
  } catch (e) {
    loadError.value = formatApiError(e)
  }
}

async function markAllRead() {
  try {
    const result = await notificationsApi.markAllRead()
    notice.value = `Marked ${result.updated} notifications as read.`
    await load()
  } catch (e) {
    loadError.value = formatApiError(e)
  }
}

async function del(id: string) {
  if (!confirm('Delete this notification?')) return
  try {
    await notificationsApi.del(id)
    await load()
  } catch (e) {
    loadError.value = formatApiError(e)
  }
}

const preferences = reactive<NotificationPreferences>({
  announcementEmail: true,
  feeReminderEmail: true,
  resultPublishedEmail: true,
  paymentReceiptEmail: true,
  urgentSms: true,
  updatedAt: null,
})
const preferencesSaving = ref(false)
const preferencesError = ref<string | null>(null)

async function loadPreferences() {
  try {
    Object.assign(preferences, await notificationsApi.getPreferences())
  } catch (e) {
    preferencesError.value = formatApiError(e)
  }
}

async function savePreferences() {
  preferencesSaving.value = true
  preferencesError.value = null
  try {
    Object.assign(
      preferences,
      await notificationsApi.updatePreferences({
        announcementEmail: preferences.announcementEmail,
        feeReminderEmail: preferences.feeReminderEmail,
        resultPublishedEmail: preferences.resultPublishedEmail,
        paymentReceiptEmail: preferences.paymentReceiptEmail,
        urgentSms: preferences.urgentSms,
      }),
    )
    notice.value = 'Notification preferences saved.'
  } catch (e) {
    preferencesError.value = formatApiError(e)
  } finally {
    preferencesSaving.value = false
  }
}

onMounted(() => Promise.all([load(), loadPreferences()]))
watch([page, perPage, statusFilter], () => {
  if (page.value !== 1) page.value = 1
  else load()
})
</script>

<template>
  <div class="space-y-6">
    <VcsPageHeader title="Notifications">
      <template #actions>
        <select
          v-model="statusFilter"
          aria-label="Filter by status"
          class="h-11 rounded-md border border-border-strong bg-surface px-3.5 text-body-sm text-text-primary focus:border-brand-primary focus:outline-none focus:ring-2 focus:ring-brand-primary/25"
        >
          <option :value="undefined">All</option>
          <option value="unread">Unread</option>
          <option value="read">Read</option>
        </select>
        <VcsButton
          v-if="items.some((n) => n.status === 'unread')"
          @click="markAllRead"
        >
          Mark all read
        </VcsButton>
      </template>
    </VcsPageHeader>

    <VcsCard>
      <div class="space-y-4 p-5">
        <div class="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 class="text-heading-sm font-semibold text-text-primary">Delivery preferences</h2>
            <p class="mt-1 text-body-sm text-text-secondary">Choose which event emails and urgent SMS messages you want to receive.</p>
          </div>
          <VcsButton size="sm" :loading="preferencesSaving" @click="savePreferences">
            Save preferences
          </VcsButton>
        </div>
        <div class="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          <label class="flex items-center gap-2 text-body-sm text-text-primary">
            <input v-model="preferences.announcementEmail" type="checkbox" class="h-4 w-4" />
            Announcement emails
          </label>
          <label class="flex items-center gap-2 text-body-sm text-text-primary">
            <input v-model="preferences.feeReminderEmail" type="checkbox" class="h-4 w-4" />
            Fee reminder emails
          </label>
          <label class="flex items-center gap-2 text-body-sm text-text-primary">
            <input v-model="preferences.resultPublishedEmail" type="checkbox" class="h-4 w-4" />
            Result publication emails
          </label>
          <label class="flex items-center gap-2 text-body-sm text-text-primary">
            <input v-model="preferences.paymentReceiptEmail" type="checkbox" class="h-4 w-4" />
            Payment receipt emails
          </label>
          <label class="flex items-center gap-2 text-body-sm text-text-primary">
            <input v-model="preferences.urgentSms" type="checkbox" class="h-4 w-4" />
            Urgent SMS (attendance, fees, results and receipts)
          </label>
        </div>
        <p v-if="preferencesError" class="rounded-md bg-danger/10 p-3 text-body-sm text-danger">
          {{ preferencesError }}
        </p>
      </div>
    </VcsCard>

    <p v-if="notice" class="rounded-md bg-success/10 p-3 text-body-sm text-success">
      {{ notice }}
    </p>
    <p v-if="loadError" class="rounded-md bg-danger/10 p-3 text-body-sm text-danger">
      {{ loadError }}
    </p>

    <VcsCard v-if="loading" flush>
      <div class="p-6">
        <VcsLoadingState variant="rows" :count="4" label="Loading notifications" />
      </div>
    </VcsCard>
    <VcsCard v-else-if="items.length === 0" flush>
      <VcsEmptyState title="No notifications." />
    </VcsCard>
    <VcsTable v-else>
      <template #caption>Notifications</template>
      <template #header>
        <tr>
          <th scope="col">Title</th>
          <th scope="col">Deliveries</th>
          <th scope="col">Status</th>
          <th scope="col">Date</th>
          <th scope="col" class="text-right">Actions</th>
        </tr>
      </template>
      <tr v-for="item in items" :key="item.id">
        <td>
          <div class="font-medium text-text-primary">{{ item.title }}</div>
          <div v-if="item.body" class="line-clamp-2 text-text-muted">
            {{ item.body }}
          </div>
          <a
            v-if="item.link"
            :href="item.link"
            class="font-medium text-brand-primary hover:underline"
          >
            View
          </a>
        </td>
        <td>
          <div v-if="item.deliveries.length" class="space-y-2">
            <div
              v-for="delivery in item.deliveries"
              :key="delivery.id"
              class="flex flex-wrap items-center gap-2"
              :title="delivery.errorMessage ?? undefined"
            >
              <span class="text-body-sm uppercase text-text-secondary">{{ delivery.channel }}</span>
              <VcsStatusBadge :status="delivery.status" />
            </div>
          </div>
          <span v-else class="text-body-sm text-text-muted">In-app only</span>
        </td>
        <td>
          <VcsStatusBadge :status="item.status" />
        </td>
        <td class="text-text-muted">
          {{ new Date(item.createdAt).toLocaleDateString('en-NG') }}
        </td>
        <td class="text-right">
          <button
            v-if="item.status === 'unread'"
            class="text-body-sm text-brand-primary hover:underline"
            @click="markRead(item.id)"
          >
            Mark read
          </button>
          <button
            class="ml-3 text-body-sm text-danger hover:underline"
            @click="del(item.id)"
          >
            Delete
          </button>
        </td>
      </tr>
    </VcsTable>

    <div
      v-if="lastPage > 1"
      class="flex flex-wrap items-center justify-between gap-3"
    >
      <VcsButton
        size="sm"
        variant="secondary"
        :disabled="page <= 1"
        @click="page--"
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
        @click="page++"
      >
        Next
      </VcsButton>
    </div>
  </div>
</template>
