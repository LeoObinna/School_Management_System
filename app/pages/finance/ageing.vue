<script setup lang="ts">
import { academicsApi } from '~/services/academics'
import { financeOpsApi } from '~/services/finance-ops'
import { formatApiError } from '~/utils/errors'
import { formatMoney } from '~/shared/utils/money'
import type { AcademicSession, AgeingReport } from '~/shared/types'

definePageMeta({ layout: 'staff', permissions: ['finance.export'] })

const sessions = ref<AcademicSession[]>([])
const report = ref<AgeingReport | null>(null)
const sessionId = ref('')
const loading = ref(true)
const loadError = ref<string | null>(null)
const apiBase = useRuntimeConfig().public.apiBaseUrl

const BUCKETS = [
  { key: 'current', label: 'Current' },
  { key: '1_30', label: '1–30 days' },
  { key: '31_60', label: '31–60 days' },
  { key: '61_90', label: '61–90 days' },
  { key: '90_plus', label: '90+ days' },
] as const

async function load() {
  loading.value = true
  loadError.value = null
  try {
    const [sessionResult, ageing] = await Promise.all([
      academicsApi.listSessions({ perPage: 100 }),
      financeOpsApi.ageing({ sessionId: sessionId.value || undefined }),
    ])
    sessions.value = sessionResult.data
    report.value = ageing
  } catch (e) {
    loadError.value = formatApiError(e)
  } finally {
    loading.value = false
  }
}

onMounted(load)
</script>

<template>
  <div class="space-y-6">
    <VcsPageHeader
      title="Debtors ageing"
      description="Outstanding invoice balances grouped by how long they have been due. Use this list to chase parents with the oldest debt first."
    />

    <VcsCard>
      <form class="flex flex-wrap items-end gap-3" @submit.prevent="load">
        <VcsSelect
          v-model="sessionId"
          label="Session"
          :options="[
            { value: '', label: 'All sessions' },
            ...sessions.map((s) => ({ value: s.id, label: s.name })),
          ]"
        />
        <VcsButton type="submit" :loading="loading">Refresh</VcsButton>
        <span v-if="report" class="text-body-sm text-text-secondary">
          As at {{ report.asOf }} · {{ report.invoiceCount }} invoice(s)
        </span>
      </form>
    </VcsCard>

    <p v-if="loadError" class="rounded-md bg-danger/10 p-3 text-body-sm text-danger">{{ loadError }}</p>

    <div v-if="report" class="grid gap-4 sm:grid-cols-2 xl:grid-cols-5">
      <VcsStatCard
        v-for="bucket in BUCKETS"
        :key="bucket.key"
        :label="bucket.label"
        :value="formatMoney(report.buckets[bucket.key])"
      />
    </div>

    <VcsCard v-if="loading" flush>
      <div class="p-6"><VcsLoadingState variant="rows" :count="6" label="Loading ageing report" /></div>
    </VcsCard>
    <VcsCard v-else-if="!report || report.rows.length === 0" flush>
      <VcsEmptyState title="No outstanding invoice balances." />
    </VcsCard>
    <VcsCard v-else flush>
      <VcsTable>
        <template #caption>Outstanding invoices by age</template>
        <template #header>
          <tr>
            <th scope="col">Invoice</th>
            <th scope="col">Student</th>
            <th scope="col">Due date</th>
            <th scope="col" class="text-right">Balance</th>
            <th scope="col">Bucket</th>
          </tr>
        </template>
        <tr v-for="row in report.rows" :key="row.invoiceId">
          <td class="font-medium text-text-primary">{{ row.invoiceNumber }}</td>
          <td class="text-text-secondary">{{ row.studentName }}</td>
          <td class="text-text-secondary">{{ row.dueDate ?? '—' }}</td>
          <td class="text-right font-medium">{{ formatMoney(row.balanceKobo) }}</td>
          <td>
            <VcsBadge>
              {{ BUCKETS.find((b) => b.key === row.bucket)?.label ?? row.bucket }}
            </VcsBadge>
          </td>
        </tr>
      </VcsTable>
    </VcsCard>

    <VcsCard v-if="report" class="text-body-sm text-text-secondary">
      Total outstanding: <strong>{{ formatMoney(report.totalKobo) }}</strong>
    </VcsCard>

    <VcsCard>
      <h2 class="font-display text-h5 text-brand-primary">Accounting exports</h2>
      <p class="mt-1 text-body-sm text-text-secondary">
        Download the ledgers your accountant needs for the period hand-off.
      </p>
      <div class="mt-4 flex flex-wrap gap-3">
        <a
          class="rounded-md border border-border px-3 py-2 text-body-sm text-text-primary hover:bg-surface-muted"
          :href="`${apiBase}/finance/export/ledger?format=csv`"
          download
        >
          Journal lines (CSV)
        </a>
        <a
          class="rounded-md border border-border px-3 py-2 text-body-sm text-text-primary hover:bg-surface-muted"
          :href="`${apiBase}/finance/export/invoices?format=csv`"
          download
        >
          Invoices (CSV)
        </a>
        <a
          class="rounded-md border border-border px-3 py-2 text-body-sm text-text-primary hover:bg-surface-muted"
          :href="`${apiBase}/finance/export/payments?format=csv`"
          download
        >
          Payments (CSV)
        </a>
      </div>
    </VcsCard>
  </div>
</template>
