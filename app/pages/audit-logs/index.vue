<script setup lang="ts">
import { useAuthStore } from '~/stores/auth'
import { auditLogsApi, downloadCsv, downloadAuditCertificate } from '~/services/reports'
import { AUDIT_LOG_RESOURCES } from '~/shared/schemas'
import { formatApiError } from '~/utils/errors'
import type { AuditLogListItem } from '~/shared/types'

definePageMeta({ layout: 'staff', permissions: ['audit_logs.view'] })

const auth = useAuthStore()
const canExport = computed(() => auth.can('reports.export'))

const loading = ref(false)
const loadError = ref<string | null>(null)
const rows = ref<AuditLogListItem[]>([])

const page = ref(1)
const perPage = 20
const total = ref(0)
const lastPage = computed(() => Math.max(1, Math.ceil(total.value / perPage)))

const filters = reactive({
  action: '',
  resource: '' as '' | (typeof AUDIT_LOG_RESOURCES)[number],
  userId: '',
  dateFrom: '',
  dateTo: '',
  search: '',
})

const expanded = ref<Set<string>>(new Set())

function toggleRow(id: string) {
  const next = new Set(expanded.value)
  if (next.has(id)) {
    next.delete(id)
  } else {
    next.add(id)
  }
  expanded.value = next
}

function prettyMetadata(raw: string | null): string {
  if (!raw) return '—'
  try {
    return JSON.stringify(JSON.parse(raw), null, 2)
  } catch {
    return raw
  }
}

async function loadAll() {
  loading.value = true
  loadError.value = null
  try {
    const result = await auditLogsApi.list({
      page: page.value,
      perPage,
      order: 'desc',
      action: filters.action || undefined,
      resource: filters.resource || undefined,
      userId: filters.userId || undefined,
      dateFrom: filters.dateFrom || undefined,
      dateTo: filters.dateTo || undefined,
      search: filters.search || undefined,
    })
    rows.value = result.data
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

function resetFilters() {
  filters.action = ''
  filters.resource = ''
  filters.userId = ''
  filters.dateFrom = ''
  filters.dateTo = ''
  filters.search = ''
  page.value = 1
  void loadAll()
}

async function exportCsv() {
  try {
    await downloadCsv('/audit-logs', 'audit-logs.csv', {
      action: filters.action || undefined,
      resource: filters.resource || undefined,
      userId: filters.userId || undefined,
      dateFrom: filters.dateFrom || undefined,
      dateTo: filters.dateTo || undefined,
      search: filters.search || undefined,
    })
  } catch (e) {
    loadError.value = e instanceof Error ? e.message : 'Export failed.'
  }
}

async function downloadAuditCert() {
  try {
    const stamp = new Date().toISOString().slice(0, 10)
    await downloadAuditCertificate(`audit-certificate-${stamp}.pdf`, {
      action: filters.action || undefined,
      resource: filters.resource || undefined,
      userId: filters.userId || undefined,
      dateFrom: filters.dateFrom || undefined,
      dateTo: filters.dateTo || undefined,
    })
  } catch (e) {
    loadError.value = e instanceof Error ? e.message : 'Export failed.'
  }
}

function fmtTimestamp(value: string): string {
  const d = new Date(value)
  return Number.isNaN(d.getTime()) ? value : d.toLocaleString('en-NG')
}

onMounted(() => {
  void loadAll()
})
</script>

<template>
  <div class="space-y-6">
    <VcsPageHeader
      title="Audit logs"
      description="Security and sensitive-operation events across the SMS."
    >
      <template v-if="canExport" #actions>
        <VcsButton variant="secondary" @click="exportCsv">Export CSV</VcsButton>
        <VcsButton @click="downloadAuditCert">Audit certificate (PDF)</VcsButton>
      </template>
    </VcsPageHeader>

    <p v-if="loadError" class="rounded-md bg-danger/10 p-3 text-body-sm text-danger">
      {{ loadError }}
    </p>

    <!-- Filters -->
    <form
      class="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3"
      @submit.prevent="applyFilters"
    >
      <VcsInput
        v-model="filters.action"
        label="Action"
        placeholder="e.g. student.create"
      />
      <VcsSelect
        v-model="filters.resource"
        label="Resource"
        :options="[
          { value: '', label: 'Any' },
          ...AUDIT_LOG_RESOURCES.map((r) => ({ value: r, label: r })),
        ]"
      />
      <VcsInput
        v-model="filters.userId"
        label="User ID"
        placeholder="UUID"
      />
      <VcsInput
        v-model="filters.dateFrom"
        label="From"
        type="date"
      />
      <VcsInput
        v-model="filters.dateTo"
        label="To"
        type="date"
      />
      <VcsInput
        v-model="filters.search"
        label="Search"
        type="search"
        placeholder="description / action"
      />
      <div class="flex gap-2 sm:col-span-2 lg:col-span-3">
        <VcsButton type="submit">Apply</VcsButton>
        <VcsButton type="button" variant="secondary" @click="resetFilters">
          Reset
        </VcsButton>
      </div>
    </form>

    <!-- Table -->
    <VcsCard v-if="loading" flush>
      <div class="p-6">
        <VcsLoadingState variant="rows" :count="3" label="Loading audit logs" />
      </div>
    </VcsCard>
    <VcsCard v-else-if="rows.length === 0" flush>
      <VcsEmptyState
        title="No audit entries"
        description="No audit entries match the filters."
      />
    </VcsCard>
    <VcsTable v-else>
      <template #caption>Audit logs</template>
      <template #header>
        <tr>
          <th scope="col">Timestamp</th>
          <th scope="col">User</th>
          <th scope="col">Action</th>
          <th scope="col">Resource</th>
          <th scope="col">Description</th>
          <th scope="col">IP</th>
        </tr>
      </template>
      <template v-for="row in rows" :key="row.id">
        <tr class="cursor-pointer" @click="toggleRow(row.id)">
          <td class="whitespace-nowrap">{{ fmtTimestamp(row.createdAt) }}</td>
          <td>
            <div class="font-medium text-text-primary">
              {{ row.userName ?? 'System / deleted user' }}
            </div>
            <div v-if="row.userEmail" class="text-caption text-text-muted">
              {{ row.userEmail }}
            </div>
          </td>
          <td class="whitespace-nowrap font-mono text-caption">{{ row.action }}</td>
          <td class="whitespace-nowrap font-mono text-caption">{{ row.resource }}</td>
          <td>{{ row.description ?? '—' }}</td>
          <td class="whitespace-nowrap font-mono text-caption text-text-muted">
            {{ row.ipAddress ?? '—' }}
          </td>
        </tr>
        <tr v-if="expanded.has(row.id)" class="bg-surface-subtle">
          <td colspan="6">
            <div class="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <div class="text-label uppercase text-text-secondary">Resource ID</div>
                <div class="mt-1 font-mono text-caption text-text-primary">
                  {{ row.resourceId ?? '—' }}
                </div>
              </div>
              <div>
                <div class="text-label uppercase text-text-secondary">User agent</div>
                <div class="mt-1 text-caption text-text-primary">
                  {{ row.userAgent ?? '—' }}
                </div>
              </div>
              <div class="sm:col-span-2">
                <div class="text-label uppercase text-text-secondary">Metadata</div>
                <pre class="mt-1 max-h-64 overflow-auto rounded-md bg-neutral-900 p-3 text-caption text-neutral-100">{{ prettyMetadata(row.metadata) }}</pre>
              </div>
            </div>
          </td>
        </tr>
      </template>
    </VcsTable>

    <!-- Pagination -->
    <div v-if="total > 0" class="flex flex-wrap items-center justify-between gap-3">
      <p class="text-body-sm text-text-secondary">
        Page {{ page }} of {{ lastPage }} · {{ total }} entries
      </p>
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
  </div>
</template>
