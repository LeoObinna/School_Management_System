<script setup lang="ts">
import { useAuthStore } from '~/stores/auth'
import { academicsApi } from '~/services/academics'
import { peopleApi } from '~/services/people'
import { financeApi } from '~/services/finance'
import { formatApiError } from '~/utils/errors'
import {
  formatMoney,
  koboToNaira,
  parseNairaToKobo,
} from '~/shared/utils/money'
import { INVOICE_STATUSES, PAYMENT_METHODS } from '~/shared/schemas'
import type {
  AcademicSession,
  FeeStructureDetail,
  FinanceApprovalRequest,
  FinanceSummary,
  InvoiceDetail,
  InvoiceInstalment,
  InvoiceListItem,
  SchoolClass,
  Student,
  Term,
} from '~/shared/types'
import type { InvoiceCreate } from '~/shared/schemas'

definePageMeta({ layout: 'staff', permissions: ['invoices.view'] })

const auth = useAuthStore()
const canCreate = computed(() => auth.can('invoices.create'))
const canUpdate = computed(() => auth.can('invoices.update'))
const canRecord = computed(() => auth.can('payments.record'))
const canVerify = computed(() => auth.can('payments.verify'))
const canRefund = computed(() => auth.can('payments.refund'))
const canApproveRefunds = computed(() => auth.can('payments.approve'))
const canManageInstalments = computed(() => auth.can('invoices.instalments.manage'))

// --- Bulk billing (Phase 3) -------------------------------------------------
const billingMode = ref<'term' | 'charge' | null>(null)

// --- Filters + lists -------------------------------------------------------
const loading = ref(false)
const loadError = ref<string | null>(null)
const invoices = ref<InvoiceListItem[]>([])
const sessions = ref<AcademicSession[]>([])
const terms = ref<Term[]>([])
const classes = ref<SchoolClass[]>([])
const summary = ref<FinanceSummary | null>(null)
const filters = reactive({
  sessionId: '',
  termId: '',
  status: '',
  studentId: '',
})

const sessionOptions = computed(() =>
  sessions.value.map((session) => ({ value: session.id, label: session.name })),
)
const termFilterOptions = computed(() => [
  { value: '', label: 'All terms' },
  ...terms.value.map((term) => ({ value: term.id, label: term.name })),
])
const createTermOptions = computed(() => [
  { value: '', label: 'No term' },
  ...terms.value.map((term) => ({ value: term.id, label: term.name })),
])
const invoiceStatusOptions = INVOICE_STATUSES.map((status) => ({
  value: status,
  label: status.replace('_', ' '),
}))
const paymentMethodOptions = PAYMENT_METHODS.map((method) => ({
  value: method,
  label: method.replace('_', ' '),
}))

async function loadTerms(sessionId: string) {
  if (!sessionId) {
    terms.value = []
    return
  }
  const page = await academicsApi.listTerms({ sessionId, perPage: 50 })
  terms.value = page.data
}

async function loadInvoices() {
  loading.value = true
  loadError.value = null
  try {
    const [res, sum] = await Promise.all([
      financeApi.listInvoices({
        sessionId: filters.sessionId || undefined,
        termId: filters.termId || undefined,
        status: (filters.status || undefined) as never,
        studentId: filters.studentId || undefined,
      }),
      auth.can('invoices.create')
        ? financeApi
            .summary({
              sessionId: filters.sessionId || undefined,
              termId: filters.termId || undefined,
            })
            .catch(() => null)
        : Promise.resolve(null),
    ])
    invoices.value = res.data
    summary.value = sum
    await loadApprovals()
  } catch (e) {
    loadError.value = formatApiError(e)
  } finally {
    loading.value = false
  }
}

// --- Maker-checker approvals (§5.4 / §19.5) --------------------------------
const approvals = ref<FinanceApprovalRequest[]>([])
const approvalBusy = ref<string | null>(null)

async function loadApprovals() {
  if (!canApproveRefunds.value) {
    approvals.value = []
    return
  }
  try {
    const res = await financeApi.listApprovalRequests({
      status: 'pending',
      perPage: 50,
    })
    approvals.value = res.data
  } catch {
    approvals.value = []
  }
}

async function approveRequest(request: FinanceApprovalRequest) {
  approvalBusy.value = request.id
  try {
    await financeApi.approveApprovalRequest(request.id)
    await loadApprovals()
    await loadInvoices()
  } catch (e) {
    loadError.value = formatApiError(e)
  } finally {
    approvalBusy.value = null
  }
}

async function rejectRequest(request: FinanceApprovalRequest) {
  const reason = window.prompt('Reason for rejecting this request?')
  if (!reason?.trim()) return
  approvalBusy.value = request.id
  try {
    await financeApi.rejectApprovalRequest(request.id, {
      reason: reason.trim(),
    })
    await loadApprovals()
  } catch (e) {
    loadError.value = formatApiError(e)
  } finally {
    approvalBusy.value = null
  }
}

watch(
  () => filters.sessionId,
  async (id) => {
    await loadTerms(id)
    await loadInvoices()
  },
)
watch([() => filters.termId, () => filters.status, () => filters.studentId], loadInvoices)

onMounted(async () => {
  try {
    const [sessPage, classPage] = await Promise.all([
      academicsApi.listSessions({ perPage: 100 }),
      academicsApi.listClasses({ perPage: 100 }),
    ])
    sessions.value = sessPage.data
    classes.value = classPage.data
    filters.sessionId =
      sessions.value.find((s) => s.isCurrent)?.id ?? sessions.value[0]?.id ?? ''
    await loadTerms(filters.sessionId)
    await loadInvoices()
  } catch (e) {
    loadError.value = formatApiError(e)
  }
})

function statusLabel(s: string, overdue: boolean) {
  if (s === 'issued' || s === 'partially_paid') {
    return overdue ? 'overdue' : s
  }
  return s
}

// --- Student picker --------------------------------------------------------
const studentResults = ref<Student[]>([])
const studentQuery = ref('')
const selectedStudent = ref<Student | null>(null)
let studentTimer: ReturnType<typeof setTimeout> | null = null

watch(studentQuery, (q) => {
  if (studentTimer) clearTimeout(studentTimer)
  if (!q.trim() || selectedStudent.value) {
    studentResults.value = []
    return
  }
  studentTimer = setTimeout(async () => {
    try {
      const page = await peopleApi.listStudents({
        search: q.trim(),
        perPage: 10,
      })
      studentResults.value = page.data
    } catch {
      studentResults.value = []
    }
  }, 250)
})

function chooseStudent(s: Student) {
  selectedStudent.value = s
  filters.studentId = s.id
  studentQuery.value = `${s.firstName} ${s.lastName} (${s.admissionNumber})`
  studentResults.value = []
}

function clearStudentFilter() {
  selectedStudent.value = null
  filters.studentId = ''
  studentQuery.value = ''
}

// --- Create invoice --------------------------------------------------------
const createOpen = ref(false)
const creating = ref(false)
const createError = ref<string | null>(null)
const structures = ref<FeeStructureDetail[]>([])
const createForm = reactive({
  termId: '',
  dueDate: '',
  issueDate: new Date().toISOString().slice(0, 10),
  notes: '',
  feeStructureId: '',
  selectedFeeItemIds: [] as string[],
  manualItems: [] as { description: string; quantity: number; unitAmount: string }[],
})

async function openCreate() {
  if (!selectedStudent.value) {
    createError.value = 'Search and select a student first.'
    return
  }
  createError.value = null
  createForm.termId = filters.termId ?? ''
  createForm.dueDate = ''
  createForm.notes = ''
  createForm.feeStructureId = ''
  createForm.selectedFeeItemIds = []
  createForm.manualItems = [{ description: '', quantity: 1, unitAmount: '' }]
  createOpen.value = true
  try {
    const res = await financeApi.listFeeStructures({
      sessionId: filters.sessionId,
      perPage: 100,
    })
    structures.value = res.data
  } catch (e) {
    createError.value = formatApiError(e)
  }
}

const selectedStructure = computed(() =>
  structures.value.find((s) => s.id === createForm.feeStructureId) ?? null,
)

// The backend treats a non-empty feeItemIds list as a complete override
// (required items are auto-added only when the list is empty), so the
// structure starts with every required item checked.
function selectStructure(id: string) {
  createForm.feeStructureId = id
  const structure = structures.value.find((s) => s.id === id)
  createForm.selectedFeeItemIds = structure
    ? structure.items.filter((i) => !i.isOptional).map((i) => i.id)
    : []
}

function onStructureChange(event: Event) {
  selectStructure((event.target as HTMLSelectElement).value)
}

function toggleFeeItem(id: string) {
  const idx = createForm.selectedFeeItemIds.indexOf(id)
  if (idx >= 0) createForm.selectedFeeItemIds.splice(idx, 1)
  else createForm.selectedFeeItemIds.push(id)
}

function addManualRow() {
  createForm.manualItems.push({ description: '', quantity: 1, unitAmount: '' })
}
function removeManualRow(i: number) {
  createForm.manualItems.splice(i, 1)
}

async function submitInvoice() {
  if (!selectedStudent.value) return
  creating.value = true
  createError.value = null
  try {
    let payload: InvoiceCreate
    if (createForm.feeStructureId) {
      if (createForm.selectedFeeItemIds.length === 0) {
        createError.value = 'Select at least one fee item.'
        creating.value = false
        return
      }
      payload = {
        studentId: selectedStudent.value.id,
        sessionId: filters.sessionId,
        termId: createForm.termId || null,
        issueDate: createForm.issueDate,
        dueDate: createForm.dueDate || null,
        notes: createForm.notes.trim() || null,
        feeStructureId: createForm.feeStructureId,
        feeItemIds: [...createForm.selectedFeeItemIds],
      }
    } else {
      const items = createForm.manualItems
        .filter((i) => i.description.trim() && i.unitAmount)
        .map((i) => ({
          description: i.description.trim(),
          quantity: Number.isFinite(i.quantity) ? i.quantity : 1,
          unitAmount: parseNairaToKobo(i.unitAmount),
        }))
      if (items.length === 0) {
        createError.value = 'Add at least one line item or choose a fee structure.'
        creating.value = false
        return
      }
      payload = {
        studentId: selectedStudent.value.id,
        sessionId: filters.sessionId,
        termId: createForm.termId || null,
        issueDate: createForm.issueDate,
        dueDate: createForm.dueDate || null,
        notes: createForm.notes.trim() || null,
        items,
      }
    }
    const invoice = await financeApi.createInvoice(payload)
    createOpen.value = false
    detailInvoice.value = invoice
    detailOpen.value = true
    await loadInvoices()
  } catch (e) {
    createError.value = formatApiError(e)
  } finally {
    creating.value = false
  }
}

// --- Invoice detail + payments ---------------------------------------------
const detailOpen = ref(false)
const detailInvoice = ref<InvoiceDetail | null>(null)
const detailError = ref<string | null>(null)
const detailNotice = ref<string | null>(null)
const busy = ref(false)
const invoiceQrFailed = ref(false)

async function openDetail(inv: InvoiceListItem) {
  detailError.value = null
  detailNotice.value = null
  invoiceQrFailed.value = false
  try {
    detailInvoice.value = await financeApi.getInvoice(inv.id)
    detailOpen.value = true
    await loadInstalments()
  } catch (e) {
    detailError.value = formatApiError(e)
  }
}

async function refreshDetail() {
  if (!detailInvoice.value) return
  detailInvoice.value = await financeApi.getInvoice(detailInvoice.value.id)
  await loadInstalments()
}

// --- Instalment plan --------------------------------------------------------
const instalments = ref<InvoiceInstalment[]>([])
const instalmentPlanOpen = ref(false)
const instalmentBusy = ref(false)
const instalmentError = ref<string | null>(null)
const instalmentForm = reactive({
  count: '3',
  firstDueDate: new Date().toISOString().slice(0, 10),
  intervalDays: '30',
})

async function loadInstalments() {
  if (!detailInvoice.value) {
    instalments.value = []
    return
  }
  try {
    instalments.value = await financeApi.listInvoiceInstalments(
      detailInvoice.value.id,
    )
  } catch {
    instalments.value = []
  }
}

function openInstalmentPlan() {
  instalmentError.value = null
  instalmentPlanOpen.value = true
}

async function generatePlan() {
  if (!detailInvoice.value) return
  instalmentError.value = null
  instalmentBusy.value = true
  try {
    instalments.value = await financeApi.generateInvoiceInstalments(
      detailInvoice.value.id,
      {
        count: Number(instalmentForm.count),
        firstDueDate: instalmentForm.firstDueDate,
        intervalDays: Number(instalmentForm.intervalDays),
      },
    )
    instalmentPlanOpen.value = false
    detailNotice.value = 'Instalment plan created.'
  } catch (e) {
    instalmentError.value = formatApiError(e)
  } finally {
    instalmentBusy.value = false
  }
}

function instalmentStatusLabel(s: InvoiceInstalment['status']) {
  return s === 'paid' ? 'Paid' : s === 'partial' ? 'Partial' : 'Pending'
}

async function issueInvoice(inv: InvoiceDetail) {
  if (!confirm(`Issue invoice ${inv.invoiceNumber}?`)) return
  busy.value = true
  try {
    detailInvoice.value = await financeApi.issueInvoice(inv.id)
    await loadInvoices()
  } catch (e) {
    detailError.value = formatApiError(e)
  } finally {
    busy.value = false
  }
}

async function voidInvoice(inv: InvoiceDetail) {
  const reason = window.prompt(
    `Void invoice ${inv.invoiceNumber}? This cannot be undone.\n\nWhy is it being voided?`,
  )
  if (!reason?.trim()) return
  busy.value = true
  detailError.value = null
  detailNotice.value = null
  try {
    const result = await financeApi.voidInvoice(inv.id, reason.trim())
    if (result.requiresApproval) {
      detailNotice.value =
        'This bill owes more than ₦50,000, so voiding it was sent to the owner for approval.'
    } else {
      detailInvoice.value = result.invoice
    }
    await loadInvoices()
    await loadApprovals()
  } catch (e) {
    detailError.value = formatApiError(e)
  } finally {
    busy.value = false
  }
}

const paymentForm = reactive({
  amount: '',
  method: 'cash' as (typeof PAYMENT_METHODS)[number],
  notes: '',
  verifyImmediately: true,
})

function openPayment(inv: InvoiceDetail) {
  paymentForm.amount = koboToNaira(inv.balance)
  paymentForm.method = 'cash'
  paymentForm.notes = ''
  paymentForm.verifyImmediately = canVerify.value
  paymentModalOpen.value = true
}

const paymentModalOpen = ref(false)

async function submitPayment() {
  if (!detailInvoice.value) return
  busy.value = true
  detailError.value = null
  try {
    const payment = await financeApi.recordPayment({
      invoiceId: detailInvoice.value.id,
      amount: parseNairaToKobo(paymentForm.amount),
      method: paymentForm.method,
      notes: paymentForm.notes.trim() || null,
      verifyImmediately: paymentForm.verifyImmediately,
    })
    paymentModalOpen.value = false
    detailNotice.value =
      paymentForm.verifyImmediately && payment.status === 'pending'
        ? 'Recorded. Cash over ₦200,000 must be confirmed by someone else, so it is waiting on the Payments page.'
        : null
    await refreshDetail()
    await loadInvoices()
  } catch (e) {
    detailError.value = formatApiError(e)
  } finally {
    busy.value = false
  }
}

async function verifyPayment(paymentId: string) {
  if (!confirm('Mark this payment as verified? A receipt will be generated.')) return
  busy.value = true
  try {
    await financeApi.verifyPayment(paymentId)
    await refreshDetail()
    await loadInvoices()
  } catch (e) {
    detailError.value = formatApiError(e)
  } finally {
    busy.value = false
  }
}

async function refundPayment(paymentId: string) {
  if (!confirm('Refund this verified payment? The invoice balance will increase.')) return
  busy.value = true
  detailNotice.value = null
  try {
    const result = await financeApi.refundPayment(paymentId, {
      notes: 'Refunded by finance officer.',
      reason: 'Refund requested by finance officer.',
    })
    if (result.requiresApproval) {
      detailNotice.value =
        'This refund is above the dual-approval threshold and was sent to a second approver.'
    }
    await refreshDetail()
    await loadInvoices()
  } catch (e) {
    detailError.value = formatApiError(e)
  } finally {
    busy.value = false
  }
}

async function adjustInvoice(inv: InvoiceDetail) {
  const amountInput = window.prompt('Adjustment amount (₦) to write off?')
  if (!amountInput) return
  const amount = parseNairaToKobo(amountInput)
  if (!amount) return
  const reason = window.prompt('Reason for this adjustment?')
  if (!reason?.trim()) return
  busy.value = true
  detailError.value = null
  detailNotice.value = null
  try {
    const result = await financeApi.adjustInvoice(inv.id, {
      amount,
      reason: reason.trim(),
    })
    detailNotice.value = result.requiresApproval
      ? 'Adjustment is above the dual-approval threshold and was sent to a second approver.'
      : 'Adjustment applied to the invoice.'
    await refreshDetail()
    await loadInvoices()
  } catch (e) {
    detailError.value = formatApiError(e)
  } finally {
    busy.value = false
  }
}
</script>

<template>
  <div class="space-y-6">
    <VcsPageHeader
      title="Invoices & payments"
      description="Bill terms and one-off charges, record and verify payments, issue refunds and receipts."
    >
      <template v-if="canCreate" #actions>
        <VcsButton variant="secondary" @click="billingMode = 'charge'">Add a charge</VcsButton>
        <VcsButton @click="billingMode = 'term'">Bill a term</VcsButton>
      </template>
    </VcsPageHeader>

    <BillingRunModal
      :open="billingMode !== null"
      :mode="billingMode ?? 'term'"
      :sessions="sessions"
      :classes="classes"
      :default-session-id="filters.sessionId"
      :can-issue="canUpdate"
      @close="billingMode = null"
      @done="loadInvoices"
    />

    <!-- Summary cards -->
    <section
      v-if="summary"
      class="grid grid-cols-2 gap-3 sm:grid-cols-4"
    >
      <VcsStatCard label="Invoiced" :value="formatMoney(summary.totalInvoiced)" />
      <VcsStatCard label="Collected" :value="formatMoney(summary.totalCollected)" />
      <VcsStatCard label="Outstanding" :value="formatMoney(summary.totalOutstanding)" />
      <VcsStatCard label="Refunded" :value="formatMoney(summary.totalRefunded)" />
    </section>

    <!-- Maker-checker queue: shown to users who can approve large refunds -->
    <VcsCard
      v-if="canApproveRefunds && approvals.length > 0"
      title="Pending finance approvals"
    >
      <VcsTable>
        <template #caption>
          Refunds and adjustments awaiting a second approver
        </template>
        <template #header>
          <tr>
            <th scope="col">Type</th>
            <th scope="col">Amount</th>
            <th scope="col">Reason</th>
            <th scope="col">Requested</th>
            <th scope="col" class="text-right">
              <span class="sr-only">Actions</span>
            </th>
          </tr>
        </template>
        <tr v-for="request in approvals" :key="request.id">
          <td class="capitalize">
            {{ request.type.replace('_', ' ') }}
          </td>
          <td class="whitespace-nowrap">
            {{ formatMoney(request.amount) }}
          </td>
          <td>{{ request.reason }}</td>
          <td class="whitespace-nowrap">
            {{ request.requestedAt.slice(0, 10) }}
          </td>
          <td>
            <div class="flex flex-wrap justify-end gap-2">
              <VcsButton
                size="sm"
                :disabled="approvalBusy === request.id"
                @click="approveRequest(request)"
              >
                Approve
              </VcsButton>
              <VcsButton
                variant="danger"
                size="sm"
                :disabled="approvalBusy === request.id"
                @click="rejectRequest(request)"
              >
                Reject
              </VcsButton>
            </div>
          </td>
        </tr>
      </VcsTable>
    </VcsCard>

    <!-- Filters -->
    <VcsCard>
      <div class="flex flex-wrap items-end gap-3">
        <VcsSelect
          v-model="filters.sessionId"
          label="Session"
          :options="sessionOptions"
          class="w-48"
        />
        <VcsSelect
          v-model="filters.termId"
          label="Term"
          :options="termFilterOptions"
          class="w-40"
        />
        <VcsSelect
          v-model="filters.status"
          label="Status"
          :options="[{ value: '', label: 'All statuses' }, ...invoiceStatusOptions]"
          class="w-40"
        />
        <div class="relative w-64">
          <VcsInput
            v-model="studentQuery"
            label="Student"
            placeholder="Search name or admission no"
          />
          <button
            v-if="filters.studentId"
            type="button"
            class="absolute right-3 top-9 z-10 text-xs text-text-muted hover:text-text-primary"
            @click="clearStudentFilter"
          >
            clear
          </button>
          <div
            v-if="studentResults.length"
            class="absolute z-20 mt-1 w-full rounded-md border border-border-default bg-surface shadow-lg"
          >
            <button
              v-for="s in studentResults"
              :key="s.id"
              type="button"
              class="block w-full px-3 py-2 text-left text-sm text-text-primary hover:bg-surface-subtle"
              @click="chooseStudent(s)"
            >
              {{ s.firstName }} {{ s.lastName }} ({{ s.admissionNumber }})
            </button>
          </div>
        </div>
        <VcsButton
          v-if="canCreate"
          :disabled="!filters.studentId"
          class="ml-auto"
          @click="openCreate"
        >
          New invoice
        </VcsButton>
      </div>
      <p
        v-if="canCreate && !filters.studentId"
        class="mt-2 text-xs text-text-muted"
      >
        Search and select a student to create an invoice.
      </p>
    </VcsCard>

    <VcsLoadingState
      v-if="loading"
      variant="rows"
      :count="5"
      label="Loading invoices"
    />
    <p
      v-else-if="loadError"
      class="rounded-md bg-danger/10 p-3 text-sm text-danger"
    >
      {{ loadError }}
    </p>

    <!-- Invoice table -->
    <VcsTable>
      <template #caption>Invoices</template>
      <template #header>
        <tr>
          <th>Invoice</th>
          <th>Student</th>
          <th>Term</th>
          <th><span class="block text-right">Total</span></th>
          <th><span class="block text-right">Paid</span></th>
          <th><span class="block text-right">Balance</span></th>
          <th><span class="block text-center">Status</span></th>
          <th><span class="sr-only">Open</span></th>
        </tr>
      </template>
      <tr
        v-for="inv in invoices"
        :key="inv.id"
        class="cursor-pointer"
        @click="openDetail(inv)"
      >
        <td class="font-medium text-brand-primary">
          {{ inv.invoiceNumber }}
        </td>
        <td class="text-text-primary">{{ inv.studentName }}</td>
        <td class="text-text-secondary">{{ inv.termName ?? '—' }}</td>
        <td class="text-right text-text-primary">
          {{ formatMoney(inv.total) }}
        </td>
        <td class="text-right text-text-secondary">
          {{ formatMoney(inv.amountPaid) }}
        </td>
        <td class="text-right font-medium text-text-primary">
          {{ formatMoney(inv.balance) }}
        </td>
        <td class="text-center">
          <VcsStatusBadge :status="statusLabel(inv.status, inv.overdue)" />
        </td>
        <td class="text-right">
          <VcsButton size="sm" variant="ghost" @click.stop="openDetail(inv)">View</VcsButton>
        </td>
      </tr>
      <tr v-if="invoices.length === 0">
        <td colspan="8">
          <VcsEmptyState title="No invoices found." />
        </td>
      </tr>
    </VcsTable>

    <!-- Detail drawer/modal -->
    <div
      v-if="detailOpen && detailInvoice"
      class="fixed inset-0 z-40 flex justify-end bg-text-primary/60"
      @click.self="detailOpen = false"
    >
      <div
        class="h-full w-full max-w-2xl overflow-y-auto bg-surface p-6 shadow-xl"
        role="dialog"
        aria-modal="true"
        :aria-label="`Invoice ${detailInvoice.invoiceNumber}`"
      >
        <div class="flex items-start justify-between gap-4">
          <div>
            <h2 class="text-h5 text-text-primary">
              {{ detailInvoice.invoiceNumber }}
            </h2>
            <p class="text-sm text-text-secondary">
              {{ detailInvoice.studentName }} ·
              {{ detailInvoice.admissionNumber }} ·
              {{ detailInvoice.termName ?? 'No term' }}
            </p>
          </div>
          <VcsButton
            variant="ghost"
            size="sm"
            class="w-9 px-0"
            aria-label="Close invoice details"
            @click="detailOpen = false"
          >
            ✕
          </VcsButton>
        </div>

        <p
          v-if="detailError"
          class="mt-3 rounded-md bg-danger/10 p-2 text-sm text-danger"
        >
          {{ detailError }}
        </p>
        <p
          v-if="detailNotice"
          class="mt-3 rounded-md bg-success/10 p-2 text-sm text-success"
        >
          {{ detailNotice }}
        </p>

        <!-- Items -->
        <VcsTable class="mt-4">
          <template #caption>Invoice line items</template>
          <template #header>
            <tr>
              <th>Description</th>
              <th><span class="block text-right">Qty</span></th>
              <th><span class="block text-right">Unit</span></th>
              <th><span class="block text-right">Total</span></th>
            </tr>
          </template>
          <tr v-for="item in detailInvoice.items" :key="item.id">
            <td class="text-text-primary">{{ item.description }}</td>
            <td class="text-right text-text-secondary">{{ item.quantity }}</td>
            <td class="text-right text-text-secondary">
              {{ formatMoney(item.unitAmount) }}
            </td>
            <td class="text-right text-text-primary">
              {{ formatMoney(item.lineTotal) }}
            </td>
          </tr>
        </VcsTable>

        <dl class="ml-auto mt-4 max-w-xs space-y-1 text-sm text-text-primary">
          <div class="flex justify-between">
            <dt class="text-text-muted">Subtotal</dt>
            <dd>{{ formatMoney(detailInvoice.subtotal) }}</dd>
          </div>
          <div class="flex justify-between">
            <dt class="text-text-muted">Discount</dt>
            <dd>-{{ formatMoney(detailInvoice.discount) }}</dd>
          </div>
          <!-- School fees carry no VAT: the line shows only when used. -->
          <div v-if="detailInvoice.tax" class="flex justify-between">
            <dt class="text-text-muted">Tax</dt>
            <dd>{{ formatMoney(detailInvoice.tax) }}</dd>
          </div>
          <div class="flex justify-between border-t border-border-default pt-1 font-medium">
            <dt>Total</dt>
            <dd>{{ formatMoney(detailInvoice.total) }}</dd>
          </div>
          <div class="flex justify-between text-success">
            <dt>Paid</dt>
            <dd>{{ formatMoney(detailInvoice.amountPaid) }}</dd>
          </div>
          <div class="flex justify-between font-semibold">
            <dt>Balance</dt>
            <dd>{{ formatMoney(detailInvoice.balance) }}</dd>
          </div>
        </dl>

        <!-- Instalment plan -->
        <div v-if="instalments.length > 0" class="mt-6">
          <div class="mb-2 flex items-center justify-between">
            <h3 class="text-h6 text-text-primary">Instalment schedule</h3>
          </div>
          <VcsTable>
            <template #header>
              <tr>
                <th>#</th>
                <th>Due date</th>
                <th><span class="block text-right">Amount</span></th>
                <th><span class="block text-right">Paid</span></th>
                <th>Status</th>
              </tr>
            </template>
            <tr v-for="ins in instalments" :key="ins.id">
              <td>{{ ins.sequence }}</td>
              <td>{{ ins.dueDate }}</td>
              <td class="text-right">{{ formatMoney(ins.amountKobo) }}</td>
              <td class="text-right">{{ formatMoney(ins.amountPaid) }}</td>
              <td>
                <span
                  :class="[
                    'inline-block rounded-full px-2 py-0.5 text-xs font-medium',
                    ins.status === 'paid'
                      ? 'bg-success/15 text-success'
                      : ins.status === 'partial'
                        ? 'bg-warning/15 text-warning'
                        : 'bg-text-muted/15 text-text-secondary',
                  ]"
                >
                  {{ instalmentStatusLabel(ins.status) }}
                </span>
              </td>
            </tr>
          </VcsTable>
        </div>

        <!-- Actions -->
        <div class="mt-5 flex flex-wrap gap-2">
          <VcsButton
            v-if="
              canManageInstalments &&
              instalments.length === 0 &&
              !['paid', 'void'].includes(detailInvoice.status) &&
              detailInvoice.amountPaid === 0 &&
              detailInvoice.total > 0
            "
            variant="secondary"
            size="sm"
            :disabled="busy"
            @click="openInstalmentPlan"
          >
            Create instalment plan
          </VcsButton>
          <VcsButton
            v-if="canUpdate && detailInvoice.status === 'draft'"
            variant="secondary"
            size="sm"
            :disabled="busy"
            @click="issueInvoice(detailInvoice)"
          >
            Issue
          </VcsButton>
          <VcsButton
            v-if="
              canRecord &&
              ['issued', 'partially_paid'].includes(detailInvoice.status) &&
              detailInvoice.balance > 0
            "
            size="sm"
            :disabled="busy"
            @click="openPayment(detailInvoice)"
          >
            Record payment
          </VcsButton>
          <VcsButton
            v-if="
              canUpdate &&
              ['issued', 'partially_paid'].includes(detailInvoice.status) &&
              detailInvoice.balance > 0
            "
            variant="secondary"
            size="sm"
            :disabled="busy"
            @click="adjustInvoice(detailInvoice)"
          >
            Adjust
          </VcsButton>
          <VcsButton
            v-if="
              canUpdate &&
              ['draft', 'issued'].includes(detailInvoice.status) &&
              detailInvoice.amountPaid === 0
            "
            variant="danger"
            size="sm"
            :disabled="busy"
            @click="voidInvoice(detailInvoice)"
          >
            Void
          </VcsButton>
        </div>

        <!-- Per-invoice bank-transfer QR (Phase 15); 404s without bank details -->
        <div
          v-if="
            !invoiceQrFailed &&
            detailInvoice.balance > 0 &&
            ['issued', 'partially_paid'].includes(detailInvoice.status)
          "
          class="mt-4"
        >
          <img
            :src="financeApi.invoiceQrUrl(detailInvoice.id)"
            alt="Invoice bank-transfer QR code"
            class="h-28 w-28 rounded border border-border-default"
            loading="lazy"
            title="Bank-transfer details + amount due"
            @error="invoiceQrFailed = true"
          >
        </div>

        <!-- Payments -->
        <h3 class="mt-6 text-sm font-semibold uppercase tracking-wide text-text-muted">
          Payments
        </h3>
        <div
          v-if="detailInvoice.payments.length === 0"
          class="mt-2 text-sm text-text-muted"
        >
          No payments recorded.
        </div>
        <ul class="mt-2 space-y-2">
          <li
            v-for="p in detailInvoice.payments"
            :key="p.id"
            class="flex flex-wrap items-center justify-between gap-2 rounded-md border border-border-default px-3 py-2 text-sm"
          >
            <div>
              <p class="font-medium text-text-primary">
                {{ formatMoney(p.amount) }}
                <VcsStatusBadge :status="p.status" class="ml-2" />
              </p>
              <p class="text-xs text-text-muted">
                {{ p.paymentReference }} · {{ p.method.replace('_', ' ') }}
              </p>
              <p v-if="p.receiptNumber" class="text-xs text-brand-primary">
                Receipt {{ p.receiptNumber }}
              </p>
            </div>
            <div class="flex gap-2">
              <a
                v-if="p.receiptNumber"
                :href="`/api/v1/payments/${p.id}/receipt/download`"
                class="text-xs font-medium text-brand-primary hover:underline"
              >
                Receipt PDF
              </a>
              <button
                v-if="canVerify && p.status === 'pending'"
                type="button"
                :disabled="busy"
                class="text-xs font-medium text-brand-primary hover:underline disabled:opacity-50"
                @click="verifyPayment(p.id)"
              >
                Verify
              </button>
              <button
                v-if="canRefund && p.status === 'verified'"
                type="button"
                :disabled="busy"
                class="text-xs font-medium text-danger hover:underline disabled:opacity-50"
                @click="refundPayment(p.id)"
              >
                Refund
              </button>
            </div>
          </li>
        </ul>
      </div>
    </div>

    <!-- Create invoice modal -->
    <VcsModal
      :open="createOpen"
      title="New invoice"
      size="lg"
      @close="createOpen = false"
    >
      <p v-if="selectedStudent" class="text-sm text-text-secondary">
        {{ selectedStudent.firstName }} {{ selectedStudent.lastName }}
        ({{ selectedStudent.admissionNumber }})
      </p>

      <p
        v-if="createError"
        class="mt-3 rounded-md bg-danger/10 p-2 text-sm text-danger"
      >
        {{ createError }}
      </p>

      <div class="mt-4 space-y-4 text-sm">
        <div class="grid grid-cols-1 gap-3 sm:grid-cols-3">
          <VcsSelect
            v-model="createForm.termId"
            label="Term"
            :options="createTermOptions"
          />
          <label class="block text-body-sm font-semibold text-text-primary">
            <span>Issue date</span>
            <input
              v-model="createForm.issueDate"
              type="date"
              class="mt-1.5 h-11 w-full rounded-md border border-border-strong bg-surface px-3.5 text-body font-normal text-text-primary focus:border-brand-primary focus:outline-none focus:ring-2 focus:ring-brand-primary/25"
            >
          </label>
          <label class="block text-body-sm font-semibold text-text-primary">
            <span>Due date</span>
            <input
              v-model="createForm.dueDate"
              type="date"
              class="mt-1.5 h-11 w-full rounded-md border border-border-strong bg-surface px-3.5 text-body font-normal text-text-primary focus:border-brand-primary focus:outline-none focus:ring-2 focus:ring-brand-primary/25"
            >
          </label>
        </div>

        <label class="block text-body-sm font-semibold text-text-primary">
          <span>Notes</span>
          <textarea
            v-model="createForm.notes"
            rows="2"
            class="mt-1.5 w-full rounded-md border border-border-strong bg-surface px-3.5 py-2.5 text-body font-normal text-text-primary focus:border-brand-primary focus:outline-none focus:ring-2 focus:ring-brand-primary/25"
          ></textarea>
        </label>

        <label class="block text-body-sm font-semibold text-text-primary">
          <span>Bill from fee structure</span>
          <select
            :value="createForm.feeStructureId"
            class="mt-1.5 h-11 w-full rounded-md border border-border-strong bg-surface px-3.5 text-body font-normal text-text-primary focus:border-brand-primary focus:outline-none focus:ring-2 focus:ring-brand-primary/25"
            @change="onStructureChange"
          >
            <option value="">— Custom line items —</option>
            <option v-for="s in structures" :key="s.id" :value="s.id">
              {{ s.name }} · {{ s.className ?? 'All classes' }}
            </option>
          </select>
        </label>

        <!-- Fee structure items -->
        <div
          v-if="selectedStructure"
          class="rounded-md border border-border-default p-3"
        >
          <p class="text-xs font-normal text-text-muted">
            Required items are included automatically; tick optional items
            to add them.
          </p>
          <ul class="mt-2 space-y-1">
            <li
              v-for="item in selectedStructure.items"
              :key="item.id"
              class="flex items-center justify-between gap-2"
            >
              <label class="flex items-center gap-2 font-normal">
                <input
                  type="checkbox"
                  class="h-4 w-4 rounded border-border-strong text-brand-primary focus:ring-brand-primary/25"
                  :checked="
                    !item.isOptional ||
                    createForm.selectedFeeItemIds.includes(item.id)
                  "
                  :disabled="!item.isOptional"
                  @change="toggleFeeItem(item.id)"
                >
                <span class="text-text-primary">{{ item.name }}</span>
                <VcsBadge
                  :tone="item.isOptional ? 'warning' : 'neutral'"
                  pill
                >
                  {{ item.isOptional ? 'optional' : 'required' }}
                </VcsBadge>
              </label>
              <span class="text-text-secondary">
                {{ formatMoney(item.amount) }}
              </span>
            </li>
          </ul>
        </div>

        <!-- Manual line items -->
        <div v-else class="space-y-2">
          <p class="text-xs font-normal text-text-muted">
            Add one or more custom line items (amounts in naira).
          </p>
          <div
            v-for="(row, i) in createForm.manualItems"
            :key="i"
            class="flex items-center gap-2"
          >
            <input
              v-model="row.description"
              placeholder="Description"
              aria-label="Line item description"
              class="h-11 min-w-0 flex-1 rounded-md border border-border-strong bg-surface px-3.5 text-body font-normal text-text-primary placeholder:text-text-muted focus:border-brand-primary focus:outline-none focus:ring-2 focus:ring-brand-primary/25"
            >
            <input
              v-model.number="row.quantity"
              type="number"
              min="1"
              step="1"
              aria-label="Quantity"
              class="h-11 w-16 rounded-md border border-border-strong bg-surface px-2 text-body font-normal text-text-primary focus:border-brand-primary focus:outline-none focus:ring-2 focus:ring-brand-primary/25"
            >
            <input
              v-model="row.unitAmount"
              inputmode="decimal"
              placeholder="₦ amount"
              aria-label="Unit amount in naira"
              class="h-11 w-32 rounded-md border border-border-strong bg-surface px-2 text-body font-normal text-text-primary placeholder:text-text-muted focus:border-brand-primary focus:outline-none focus:ring-2 focus:ring-brand-primary/25"
            >
            <VcsButton
              variant="ghost"
              size="sm"
              class="w-9 shrink-0 px-0"
              :aria-label="`Remove line item ${i + 1}`"
              @click="removeManualRow(i)"
            >
              ✕
            </VcsButton>
          </div>
          <VcsButton variant="ghost" size="sm" @click="addManualRow">
            + Add line item
          </VcsButton>
        </div>
      </div>

      <template #footer>
        <VcsButton variant="secondary" @click="createOpen = false">
          Cancel
        </VcsButton>
        <VcsButton :disabled="creating" @click="submitInvoice">
          {{ creating ? 'Creating…' : 'Create invoice' }}
        </VcsButton>
      </template>
    </VcsModal>

    <!-- Record payment modal -->
    <VcsModal
      :open="paymentModalOpen"
      title="Record payment"
      @close="paymentModalOpen = false"
    >
      <div class="space-y-4">
        <VcsInput
          v-model="paymentForm.amount"
          label="Amount"
          inputmode="decimal"
        />
        <VcsSelect
          v-model="paymentForm.method"
          label="Method"
          :options="paymentMethodOptions"
        />
        <label class="block text-body-sm font-semibold text-text-primary">
          <span>Notes</span>
          <textarea
            v-model="paymentForm.notes"
            rows="2"
            class="mt-1.5 w-full rounded-md border border-border-strong bg-surface px-3.5 py-2.5 text-body font-normal text-text-primary focus:border-brand-primary focus:outline-none focus:ring-2 focus:ring-brand-primary/25"
          ></textarea>
        </label>
        <label
          v-if="canVerify"
          class="flex items-center gap-2 text-sm text-text-secondary"
        >
          <input
            v-model="paymentForm.verifyImmediately"
            type="checkbox"
            class="h-4 w-4 rounded border-border-strong text-brand-primary focus:ring-brand-primary/25"
          >
          Verify immediately (issue receipt)
        </label>
      </div>
      <template #footer>
        <VcsButton variant="secondary" @click="paymentModalOpen = false">
          Cancel
        </VcsButton>
        <VcsButton :disabled="busy" @click="submitPayment">
          {{ busy ? 'Saving…' : 'Record' }}
        </VcsButton>
      </template>
    </VcsModal>

    <!-- Instalment plan modal -->
    <VcsModal
      :open="instalmentPlanOpen"
      title="Create instalment plan"
      @close="instalmentPlanOpen = false"
    >
      <div class="space-y-4">
        <p v-if="instalmentError" class="rounded-md bg-danger/10 p-2 text-sm text-danger">
          {{ instalmentError }}
        </p>
        <p class="text-sm text-text-secondary">
          Split the invoice total into equal dated payments. The rounding
          remainder is added to the final instalment.
        </p>
        <VcsInput
          v-model="instalmentForm.count"
          label="Number of instalments"
          type="number"
          :min="1"
          :max="24"
        />
        <VcsInput
          v-model="instalmentForm.firstDueDate"
          label="First due date"
          type="date"
        />
        <VcsInput
          v-model="instalmentForm.intervalDays"
          label="Days between instalments"
          type="number"
          :min="1"
          :max="365"
        />
      </div>
      <template #footer>
        <VcsButton variant="secondary" @click="instalmentPlanOpen = false">
          Cancel
        </VcsButton>
        <VcsButton :disabled="instalmentBusy" @click="generatePlan">
          {{ instalmentBusy ? 'Creating…' : 'Create plan' }}
        </VcsButton>
      </template>
    </VcsModal>
  </div>
</template>
