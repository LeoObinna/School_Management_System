<script setup lang="ts">
import { useAuthStore } from '~/stores/auth'
import { academicsApi } from '~/services/academics'
import { financeApi } from '~/services/finance'
import { formatApiError } from '~/utils/errors'
import { formatMoney } from '~/shared/utils/money'
import { PAYMENT_METHODS, PAYMENT_STATUSES } from '~/shared/schemas'
import type {
  AcademicSession,
  PaymentListItem,
  PaymentMethod,
  PaymentStatus,
  PaymentTrackingSummary,
} from '~/shared/types'

definePageMeta({ layout: 'staff', permissions: ['payments.view'] })

const auth = useAuthStore()
const canVerify = computed(() => auth.can('payments.verify'))

const sessions = ref<AcademicSession[]>([])
const payments = ref<PaymentListItem[]>([])
const summary = reactive<PaymentTrackingSummary>({
  pendingCount: 0,
  verifiedAmount: 0,
  refundedAmount: 0,
})
const filters = reactive({
  search: '',
  sessionId: '',
  status: '' as PaymentStatus | '',
  method: '' as PaymentMethod | '',
  dateFrom: '',
  dateTo: '',
})
const loading = ref(true)
const loadError = ref<string | null>(null)
const notice = ref<string | null>(null)
const verifyingId = ref<string | null>(null)
const page = ref(1)
const perPage = 25
const total = ref(0)
const lastPage = ref(1)

async function loadSessions() {
  try {
    const result = await academicsApi.listSessions({ perPage: 100 })
    sessions.value = result.data
  } catch (e) {
    loadError.value = formatApiError(e)
  }
}

async function loadPayments() {
  loading.value = true
  loadError.value = null
  try {
    const result = await financeApi.listPayments({
      page: page.value,
      perPage,
      search: filters.search.trim() || undefined,
      sessionId: filters.sessionId || undefined,
      status: filters.status || undefined,
      method: filters.method || undefined,
      dateFrom: filters.dateFrom || undefined,
      dateTo: filters.dateTo || undefined,
    })
    payments.value = result.data
    total.value = result.meta.total
    lastPage.value = result.meta.lastPage
    Object.assign(summary, result.summary)
  } catch (e) {
    loadError.value = formatApiError(e)
  } finally {
    loading.value = false
  }
}

function applyFilters() {
  page.value = 1
  notice.value = null
  return loadPayments()
}

function resetFilters() {
  Object.assign(filters, {
    search: '',
    sessionId: '',
    status: '',
    method: '',
    dateFrom: '',
    dateTo: '',
  })
  return applyFilters()
}

async function verify(payment: PaymentListItem) {
  if (!confirm(`Verify ${payment.paymentReference}? A receipt will be generated.`)) return
  verifyingId.value = payment.id
  loadError.value = null
  notice.value = null
  try {
    await financeApi.verifyPayment(payment.id)
    notice.value = `${payment.paymentReference} verified and its receipt generated.`
    await loadPayments()
  } catch (e) {
    loadError.value = formatApiError(e)
  } finally {
    verifyingId.value = null
  }
}

function displayDate(value: string | null) {
  return value ? new Date(value).toLocaleString('en-NG') : '—'
}

function displayMethod(method: PaymentMethod) {
  return method.replaceAll('_', ' ')
}

onMounted(() => Promise.all([loadSessions(), loadPayments()]))
</script>

<template>
  <div class="space-y-6">
    <VcsPageHeader
      title="Payment tracking"
      description="Search the payment ledger, reconcile pending payments and access verified receipts. Totals reflect every payment matching the filters, not only the current page."
    >
      <template #actions>
        <VcsButton to="/finance/invoices" variant="secondary">
          Manage invoices
        </VcsButton>
      </template>
    </VcsPageHeader>

    <div class="grid gap-4 sm:grid-cols-3">
      <VcsStatCard
        label="Verified payments"
        :value="formatMoney(summary.verifiedAmount)"
        :loading="loading"
        hint="Verified amount matching the filters"
      />
      <VcsStatCard
        label="Pending verification"
        :value="summary.pendingCount"
        :loading="loading"
        hint="Payments awaiting reconciliation"
      />
      <VcsStatCard
        label="Refunded payments"
        :value="formatMoney(summary.refundedAmount)"
        :loading="loading"
        hint="Refunded amount matching the filters"
      />
    </div>

    <VcsCard flush>
      <form class="grid gap-4 p-4 md:grid-cols-2 xl:grid-cols-6" @submit.prevent="applyFilters">
        <div class="md:col-span-2">
          <VcsInput
            v-model="filters.search"
            label="Search"
            placeholder="Payment, invoice, student or provider reference"
          />
        </div>
        <VcsSelect
          v-model="filters.sessionId"
          label="Session"
          :options="[
            { value: '', label: 'All sessions' },
            ...sessions.map((s) => ({ value: s.id, label: s.name })),
          ]"
        />
        <VcsSelect
          v-model="filters.status"
          label="Status"
          :options="[
            { value: '', label: 'All statuses' },
            ...PAYMENT_STATUSES.map((status) => ({
              value: status,
              label: status.replaceAll('_', ' '),
            })),
          ]"
        />
        <VcsSelect
          v-model="filters.method"
          label="Method"
          :options="[
            { value: '', label: 'All methods' },
            ...PAYMENT_METHODS.map((method) => ({
              value: method,
              label: displayMethod(method),
            })),
          ]"
        />
        <div class="grid grid-cols-2 gap-3 md:col-span-2 xl:col-span-2">
          <VcsInput v-model="filters.dateFrom" type="date" label="From" />
          <VcsInput v-model="filters.dateTo" type="date" label="To" />
        </div>
        <div class="flex flex-wrap items-end gap-2 md:col-span-2 xl:col-span-4">
          <VcsButton type="submit" :loading="loading">Apply filters</VcsButton>
          <VcsButton type="button" variant="ghost" @click="resetFilters">Reset</VcsButton>
        </div>
      </form>
    </VcsCard>

    <p v-if="notice" class="rounded-md bg-success/10 p-3 text-body-sm text-success">
      {{ notice }}
    </p>
    <p v-if="loadError" class="rounded-md bg-danger/10 p-3 text-body-sm text-danger">
      {{ loadError }}
    </p>

    <VcsCard v-if="loading" flush>
      <div class="p-6">
        <VcsLoadingState variant="rows" :count="6" label="Loading payments" />
      </div>
    </VcsCard>
    <VcsCard v-else-if="payments.length === 0" flush>
      <VcsEmptyState title="No payments match these filters." />
    </VcsCard>
    <VcsCard v-else flush>
      <VcsTable>
        <template #caption>Filtered payment ledger</template>
        <template #header>
          <tr>
            <th scope="col">Payment</th>
            <th scope="col">Student / invoice</th>
            <th scope="col">Date</th>
            <th scope="col">Method</th>
            <th scope="col" class="text-right">Amount</th>
            <th scope="col">Status</th>
            <th scope="col" class="text-right">Actions</th>
          </tr>
        </template>
        <tr v-for="payment in payments" :key="payment.id">
          <td>
            <div class="font-medium text-text-primary">{{ payment.paymentReference }}</div>
            <div v-if="payment.providerReference" class="text-body-sm text-text-muted">
              Provider: {{ payment.providerReference }}
            </div>
          </td>
          <td>
            <div class="font-medium text-text-primary">{{ payment.studentName }}</div>
            <div class="text-body-sm text-text-secondary">
              {{ payment.admissionNumber }} · {{ payment.invoiceNumber }}
            </div>
          </td>
          <td class="text-text-secondary">{{ displayDate(payment.paidAt ?? payment.createdAt) }}</td>
          <td class="capitalize text-text-secondary">{{ displayMethod(payment.method) }}</td>
          <td class="text-right font-medium text-text-primary">{{ formatMoney(payment.amount) }}</td>
          <td><VcsStatusBadge :status="payment.status" /></td>
          <td>
            <div class="flex flex-wrap justify-end gap-2">
              <VcsButton
                v-if="payment.status === 'pending' && canVerify"
                size="sm"
                :loading="verifyingId === payment.id"
                @click="verify(payment)"
              >
                Verify
              </VcsButton>
              <VcsButton
                v-if="payment.receiptNumber"
                :href="`/api/v1/payments/${payment.id}/receipt/download`"
                size="sm"
                variant="secondary"
              >
                Receipt
              </VcsButton>
            </div>
          </td>
        </tr>
      </VcsTable>
    </VcsCard>

    <div v-if="lastPage > 1" class="flex flex-wrap items-center justify-between gap-3">
      <VcsButton size="sm" variant="secondary" :disabled="page <= 1" @click="page--; loadPayments()">
        Previous
      </VcsButton>
      <span class="text-body-sm text-text-secondary">
        Page {{ page }} of {{ lastPage }} ({{ total }} payments)
      </span>
      <VcsButton size="sm" variant="secondary" :disabled="page >= lastPage" @click="page++; loadPayments()">
        Next
      </VcsButton>
    </div>
  </div>
</template>
