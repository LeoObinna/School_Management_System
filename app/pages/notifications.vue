<script setup lang="ts">
import { notificationsApi } from '~/services/communication'
import { formatApiError } from '~/utils/errors'
import type { Notification } from '~/shared/types'

definePageMeta({ layout: 'staff', permissions: ['notifications.view'] })

const loading = ref(false)
const loadError = ref<string | null>(null)
const notice = ref<string | null>(null)
const items = ref<Notification[]>([])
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

onMounted(load)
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
          <VcsStatusBadge :status="item.status" />
        </td>
        <td class="text-text-muted">
          {{ new Date(item.createdAt).toLocaleDateString() }}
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
