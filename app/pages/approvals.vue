<script setup lang="ts">
import { approvalsApi } from '~/services/approvals'
import { useAuthStore } from '~/stores/auth'
import { formatApiError } from '~/utils/errors'
import type { ApprovalRequestSummary } from '~/shared/types'

definePageMeta({ layout: 'staff', permissions: ['approvals.view'] })

const auth = useAuthStore()
const canDecide = computed(() => auth.can('approvals.decide'))
const requests = ref<ApprovalRequestSummary[]>([])
const loading = ref(true)
const error = ref<string | null>(null)
const workingId = ref<string | null>(null)

async function loadRequests() {
  loading.value = true
  error.value = null
  try {
    const result = await approvalsApi.list({ status: 'pending' })
    requests.value = result.data
  } catch (e) {
    error.value = formatApiError(e)
  } finally {
    loading.value = false
  }
}

async function decide(id: string, decision: 'approve' | 'reject') {
  workingId.value = id
  error.value = null
  try {
    await approvalsApi.decide(id, { decision })
    await loadRequests()
  } catch (e) {
    error.value = formatApiError(e)
  } finally {
    workingId.value = null
  }
}

function formatDate(value: string): string {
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

onMounted(() => {
  void loadRequests()
})
</script>

<template>
  <div class="space-y-6">
    <VcsPageHeader
      title="Approvals"
      subtitle="Pending exam papers, result publications and report cards awaiting a decision."
    >
      <template #actions>
        <VcsButton variant="secondary" size="sm" :disabled="loading" @click="loadRequests">
          Refresh
        </VcsButton>
      </template>
    </VcsPageHeader>

    <VcsCard>
      <p v-if="error" class="text-body-sm text-danger" role="alert">{{ error }}</p>
      <VcsLoadingState v-if="loading" variant="rows" :count="4" label="Loading approvals" />
      <p v-else-if="requests.length === 0" class="text-body-sm text-text-muted">
        No approvals are waiting for a decision.
      </p>
      <div v-else class="overflow-x-auto">
        <table class="w-full text-left text-body-sm">
          <thead>
            <tr class="border-b border-border-default">
              <th scope="col" class="py-2 pr-3">Request</th>
              <th scope="col" class="py-2 pr-3">Requested by</th>
              <th scope="col" class="py-2 pr-3">Waiting on</th>
              <th scope="col" class="py-2 pr-3">Submitted</th>
              <th scope="col" class="py-2 text-right">Decision</th>
            </tr>
          </thead>
          <tbody>
            <tr
              v-for="request in requests"
              :key="request.id"
              class="border-b border-border-subtle last:border-0"
            >
              <td class="py-3 pr-3">
                <span class="font-medium text-text-primary">{{ request.requestKind }}</span>
                <span class="block text-caption text-text-muted">{{ request.resourceType }}</span>
              </td>
              <td class="py-3 pr-3">{{ request.requestedByName ?? '—' }}</td>
              <td class="py-3 pr-3">{{ request.currentRoleSlug ?? '—' }}</td>
              <td class="py-3 pr-3">{{ formatDate(request.requestedAt) }}</td>
              <td class="py-3 text-right">
                <div v-if="canDecide" class="flex justify-end gap-2">
                  <VcsButton
                    size="sm"
                    :disabled="workingId === request.id"
                    @click="decide(request.id, 'approve')"
                  >
                    Approve
                  </VcsButton>
                  <VcsButton
                    variant="secondary"
                    size="sm"
                    :disabled="workingId === request.id"
                    @click="decide(request.id, 'reject')"
                  >
                    Reject
                  </VcsButton>
                </div>
                <span v-else class="text-text-muted">Awaiting decision</span>
              </td>
            </tr>
          </tbody>
        </table>
      </div>
    </VcsCard>
  </div>
</template>
