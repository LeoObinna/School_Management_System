<script setup lang="ts">
/**
 * Phase 15 billing panel — invoices, Paystack checkout, QR codes, bank
 * details and receipts. Extracted verbatim from pages/billing.vue in
 * Phase 16B so the parent portal (pages/portal/parent/fees.vue) and the
 * legacy /billing page share one implementation. Layout-agnostic: the
 * pages own the page frame (layout meta, definePageMeta).
 */
import { examsApi } from '~/services/exams'
import { financeApi } from '~/services/finance'
import { formatApiError } from '~/utils/errors'
import {
  formatMoney,
  koboToNaira,
  parseNairaToKobo,
} from '~/shared/utils/money'
import type {
  InvoiceDetail,
  InvoiceListItem,
  MySchoolContext,
  OfficeBankDetails,
} from '~/shared/types'

// --- School context (studentId / children) ---------------------------------
const ctx = ref<MySchoolContext | null>(null)
const ctxLoading = ref(true)
const ctxError = ref<string | null>(null)
const selectedStudentId = ref('')

async function loadContext() {
  ctxLoading.value = true
  ctxError.value = null
  try {
    ctx.value = await examsApi.getMySchoolContext()
    if (ctx.value.studentId) selectedStudentId.value = ctx.value.studentId
    else if (ctx.value.children[0])
      selectedStudentId.value = ctx.value.children[0].id
  } catch (e) {
    ctxError.value = formatApiError(e)
  } finally {
    ctxLoading.value = false
  }
}

const isParent = computed(() => Boolean(ctx.value && ctx.value.children.length > 0))
const isStudent = computed(() => Boolean(ctx.value && ctx.value.studentId))

// --- Invoices --------------------------------------------------------------
const loading = ref(false)
const loadError = ref<string | null>(null)
const invoices = ref<InvoiceListItem[]>([])

// False until the first bills arrive, so Paid/Balance never flash ₦0.00.
const invoicesLoaded = ref(false)

async function loadInvoices() {
  if (!selectedStudentId.value) {
    invoices.value = []
    invoicesLoaded.value = true
    return
  }
  loading.value = true
  loadError.value = null
  try {
    const res = await financeApi.listInvoices({
      studentId: selectedStudentId.value,
    })
    invoices.value = res.data
  } catch (e) {
    loadError.value = formatApiError(e)
  } finally {
    loading.value = false
    invoicesLoaded.value = true
  }
}

watch(selectedStudentId, loadInvoices)

onMounted(async () => {
  await loadContext()
  if (!ctxError.value) await loadInvoices()
  try {
    paystackEnabled.value = (await financeApi.getPaystackConfig()).enabled
  } catch {
    paystackEnabled.value = false
  }
  try {
    bankDetails.value = await financeApi.getOfficeBankDetails()
  } catch {
    bankDetails.value = null
  }
  paymentConfigLoaded.value = true
})

// With no bank account saved and no online payment, parents are sent to
// the office with its contact details rather than shown a bank-transfer
// note with no account number (workflow audit, December 2026).
const paymentConfigLoaded = ref(false)
const { data: siteSettings } = usePublicSiteSettings()
const noPaymentSetUp = computed(
  () => paymentConfigLoaded.value && !paystackEnabled.value && !hasBankDetails.value,
)
const officeContact = computed(() =>
  [siteSettings.value?.phone, siteSettings.value?.email].filter(Boolean).join(' · '),
)

// Totals (kobo integers, summed exactly)
const totalBalance = computed(() =>
  invoices.value
    .filter((i) => i.status !== 'void')
    .reduce((acc, i) => acc + i.balance, 0),
)
const totalPaid = computed(() =>
  invoices.value.reduce((acc, i) => acc + i.amountPaid, 0),
)

function statusLabel(s: string, overdue: boolean) {
  if ((s === 'issued' || s === 'partially_paid') && overdue) return 'overdue'
  return s
}

// --- Invoice detail (read-only) --------------------------------------------
const detailOpen = ref(false)
const detail = ref<InvoiceDetail | null>(null)
const detailError = ref<string | null>(null)

// --- Online checkout (Phase 15) ---------------------------------------------
const paystackEnabled = ref(false)
const payAmount = ref('')
const payBusy = ref(false)
const payError = ref<string | null>(null)

// --- Bank transfer + QR (Phase 15) ------------------------------------------
const bankDetails = ref<OfficeBankDetails | null>(null)
const officeQrFailed = ref(false)
const invoiceQrFailed = ref(false)
const hasBankDetails = computed(() =>
  Boolean(bankDetails.value?.bankName && bankDetails.value?.accountNumber),
)

const detailPayable = computed(() =>
  Boolean(
    detail.value &&
      detail.value.balance > 0 &&
      ['issued', 'partially_paid'].includes(detail.value.status),
  ),
)

async function startCheckout() {
  if (!detail.value) return
  payError.value = null
  let amount: number
  try {
    amount = parseNairaToKobo(payAmount.value)
  } catch {
    payError.value = 'Enter a valid amount (e.g. 50000 or 50000.00).'
    return
  }
  if (amount <= 0 || amount > detail.value.balance) {
    payError.value = `Enter an amount between ₦0.01 and the balance of ${formatMoney(detail.value.balance)}.`
    return
  }
  payBusy.value = true
  try {
    const res = await financeApi.initializePaystack({
      invoiceId: detail.value.id,
      amount,
    })
    // Hosted-redirect flow: leave the app for Paystack's checkout.
    window.location.href = res.authorizationUrl
  } catch (e) {
    payError.value = formatApiError(e)
    payBusy.value = false
  }
}

async function openDetail(inv: InvoiceListItem) {
  detailError.value = null
  payError.value = null
  invoiceQrFailed.value = false
  try {
    detail.value = await financeApi.getInvoice(inv.id)
    payAmount.value = koboToNaira(detail.value.balance)
    detailOpen.value = true
  } catch (e) {
    detailError.value = formatApiError(e)
  }
}
</script>

<template>
  <div class="mx-auto max-w-4xl space-y-6 px-4 py-8">
    <VcsPageHeader
      title="My billing"
      description="Invoices, payment history and receipts."
    />

    <VcsLoadingState
      v-if="ctxLoading"
      variant="text"
      :count="2"
      label="Loading…"
    />
    <p
      v-else-if="ctxError"
      class="rounded-md border border-danger/30 bg-danger/10 p-3 text-body-sm text-danger"
    >
      {{ ctxError }}
    </p>
    <div
      v-else-if="!isParent && !isStudent"
      class="rounded-md border border-warning/30 bg-warning/10 p-4 text-body-sm text-warning"
    >
      Your account is not linked to a student profile. Please contact the school
      office if you expected to see billing here.
    </div>

    <template v-else>
      <section class="flex flex-wrap items-end gap-4">
        <VcsSelect
          v-if="isParent"
          v-model="selectedStudentId"
          label="Child"
          :options="(ctx?.children ?? []).map((child) => ({
            label: `${child.name} (${child.admissionNumber ?? '—'})`,
            value: child.id,
          }))"
          class="w-full sm:w-72"
        />
        <div class="ml-auto grid w-full grid-cols-2 gap-3 sm:w-auto">
          <VcsStatCard
            label="Paid"
            :value="formatMoney(totalPaid)"
            :loading="loading || !invoicesLoaded"
            class="min-w-36 text-right"
          />
          <VcsStatCard
            label="Balance"
            :value="formatMoney(totalBalance)"
            :loading="loading || !invoicesLoaded"
            class="min-w-36 text-right"
          />
        </div>
      </section>

      <VcsCard v-if="noPaymentSetUp">
        <h2 class="text-h5 text-text-primary">How to pay</h2>
        <p class="mt-1 text-body-sm text-text-secondary">
          Pay at the school office. Your payment will be recorded and a receipt
          will appear here.
        </p>
        <p v-if="officeContact" class="mt-1 text-body-sm font-medium text-text-primary">
          School office: {{ officeContact }}
        </p>
      </VcsCard>

      <!-- Bank transfer + office QR (Phase 15) -->
      <VcsCard v-if="hasBankDetails && bankDetails">
        <div class="flex flex-wrap items-center gap-4">
          <div class="min-w-0 flex-1">
            <h2 class="text-h5 text-text-primary">
              Pay by bank transfer
            </h2>
            <p class="mt-1 text-body-sm text-text-secondary">
              {{ bankDetails.bankName }} · {{ bankDetails.accountName }} ·
              <span class="font-medium text-text-primary">{{ bankDetails.accountNumber }}</span>
            </p>
            <p class="mt-1 text-caption text-text-muted">
              Use your invoice number as the transfer reference. Your payment
              is recorded and a receipt issued here once verified.
            </p>
          </div>
          <img
            v-if="!officeQrFailed"
            :src="financeApi.officeQrUrl()"
            alt="School bank details QR code"
            class="h-24 w-24 shrink-0 rounded border border-border-default"
            loading="lazy"
            @error="officeQrFailed = true"
          >
        </div>
      </VcsCard>

      <VcsLoadingState
        v-if="loading"
        label="Loading invoices…"
      />
      <p
        v-else-if="loadError"
        class="rounded-md border border-danger/30 bg-danger/10 p-3 text-body-sm text-danger"
      >
        {{ loadError }}
      </p>
      <VcsCard v-else-if="invoices.length === 0" flush>
        <VcsEmptyState title="No invoices on record." />
      </VcsCard>

      <template v-else>
      <!-- Phones: one card per bill so balance and status stay visible. -->
      <ul class="space-y-3 sm:hidden">
        <li v-for="inv in invoices" :key="inv.id">
          <button
            type="button"
            class="w-full rounded-lg border border-border-default bg-surface p-4 text-left"
            @click="openDetail(inv)"
          >
            <div class="flex items-start justify-between gap-3">
              <div class="min-w-0">
                <p class="font-medium text-brand-primary">{{ inv.invoiceNumber }}</p>
                <p class="text-caption text-text-muted">
                  {{ inv.termName ?? '—' }}<template v-if="inv.dueDate"> · due {{ inv.dueDate }}</template>
                </p>
              </div>
              <VcsStatusBadge :status="statusLabel(inv.status, inv.overdue)" />
            </div>
            <div class="mt-3 flex items-baseline justify-between text-body-sm">
              <span class="text-text-muted">Total {{ formatMoney(inv.total) }}</span>
              <span class="font-semibold text-text-primary">
                Balance {{ formatMoney(inv.balance) }}
              </span>
            </div>
          </button>
        </li>
      </ul>
      <div class="hidden sm:block">
      <VcsTable>
        <template #caption>Invoices, balances and payment status</template>
        <template #header>
          <tr>
            <th scope="col">Invoice</th>
            <th scope="col">Term</th>
            <th scope="col">Due</th>
            <th scope="col" class="text-right">Total</th>
            <th scope="col" class="text-right">Balance</th>
            <th scope="col" class="text-center">Status</th>
            <th scope="col"><span class="sr-only">Open</span></th>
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
          <td class="text-text-secondary">{{ inv.termName ?? '—' }}</td>
          <td class="text-text-secondary">{{ inv.dueDate ?? '—' }}</td>
          <td class="text-right text-text-primary">
            {{ formatMoney(inv.total) }}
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
      </VcsTable>
      </div>
      </template>
    </template>

    <!-- Invoice detail -->
    <div
      v-if="detailOpen && detail"
      class="fixed inset-0 z-40 flex justify-end bg-neutral-900/40"
      @click.self="detailOpen = false"
    >
      <div class="h-full w-full max-w-2xl overflow-y-auto bg-surface p-6 text-text-primary shadow-lg">
        <div class="flex items-start justify-between gap-4">
          <div>
            <h2 class="text-h5 text-text-primary">
              {{ detail.invoiceNumber }}
            </h2>
            <p class="text-body-sm text-text-secondary">
              {{ detail.termName ?? 'No term' }} ·
              issued {{ detail.issueDate ?? '—' }}
            </p>
          </div>
          <VcsButton
            variant="ghost"
            size="sm"
            aria-label="Close invoice details"
            @click="detailOpen = false"
          >
            ✕
          </VcsButton>
        </div>

        <p
          v-if="detailError"
          class="mt-3 rounded-md border border-danger/30 bg-danger/10 p-2 text-body-sm text-danger"
        >
          {{ detailError }}
        </p>

        <VcsTable class="mt-4">
          <template #caption>Invoice line items</template>
          <template #header>
            <tr>
              <th scope="col">Description</th>
              <th scope="col" class="text-right">Qty</th>
              <th scope="col" class="text-right">Unit</th>
              <th scope="col" class="text-right">Total</th>
            </tr>
          </template>
          <tr v-for="item in detail.items" :key="item.id">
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

        <dl class="ml-auto mt-4 max-w-xs space-y-1 text-body-sm">
          <div class="flex justify-between">
            <dt class="text-text-secondary">Subtotal</dt>
            <dd>{{ formatMoney(detail.subtotal) }}</dd>
          </div>
          <div class="flex justify-between">
            <dt class="text-text-secondary">Discount</dt>
            <dd>-{{ formatMoney(detail.discount) }}</dd>
          </div>
          <!-- School fees carry no VAT: the line shows only when used. -->
          <div v-if="detail.tax" class="flex justify-between">
            <dt class="text-text-secondary">Tax</dt>
            <dd>{{ formatMoney(detail.tax) }}</dd>
          </div>
          <div class="flex justify-between border-t border-border-default pt-1 font-medium">
            <dt>Total</dt>
            <dd>{{ formatMoney(detail.total) }}</dd>
          </div>
          <div class="flex justify-between text-success">
            <dt>Paid</dt>
            <dd>{{ formatMoney(detail.amountPaid) }}</dd>
          </div>
          <div class="flex justify-between font-semibold">
            <dt>Balance</dt>
            <dd>{{ formatMoney(detail.balance) }}</dd>
          </div>
        </dl>

        <!-- Online checkout (Phase 15) -->
        <section v-if="detailPayable" class="mt-6 rounded-md border border-border-default p-4">
          <template v-if="paystackEnabled">
            <h3 class="text-body-sm font-semibold text-text-primary">Pay online</h3>
            <p class="mt-1 text-caption text-text-secondary">
              Card, bank transfer or USSD via Paystack. Partial payments are
              accepted — enter any amount up to the balance.
            </p>
            <div class="mt-3 flex flex-wrap items-end gap-3">
              <VcsInput
                v-model="payAmount"
                label="Amount (₦)"
                inputmode="decimal"
                placeholder="0.00"
                class="w-40"
              />
              <VcsButton
                :disabled="payBusy"
                :loading="payBusy"
                @click="startCheckout"
              >
                {{ payBusy ? 'Redirecting…' : 'Pay online' }}
              </VcsButton>
            </div>
            <p
              v-if="payError"
              class="mt-2 rounded-md border border-danger/30 bg-danger/10 p-2 text-body-sm text-danger"
            >
              {{ payError }}
            </p>
            <div
              v-if="hasBankDetails && !invoiceQrFailed"
              class="mt-4 border-t border-border-default pt-3"
            >
              <p class="text-caption text-text-secondary">
                Or pay by bank transfer — scan for the account details and
                amount due.
              </p>
              <img
                :src="financeApi.invoiceQrUrl(detail.id)"
                alt="Invoice payment QR code"
                class="mt-2 h-28 w-28 rounded border border-border-default"
                loading="lazy"
                @error="invoiceQrFailed = true"
              >
            </div>
          </template>
          <template v-else>
            <h3 class="text-body-sm font-semibold text-text-primary">
              {{ hasBankDetails ? 'Pay by bank transfer' : 'Pay at the school office' }}
            </h3>
            <p class="mt-1 text-caption text-text-secondary">
              <template v-if="hasBankDetails">
                Pay by bank transfer or at the school office, using the invoice
                number as the reference. Your payment will be recorded and a
                receipt issued here once verified.
              </template>
              <template v-else>
                Your payment will be recorded and a receipt issued here.
                <span v-if="officeContact">School office: {{ officeContact }}</span>
              </template>
            </p>
            <p
              v-if="hasBankDetails && bankDetails"
              class="mt-2 text-body-sm text-text-secondary"
            >
              {{ bankDetails.bankName }} · {{ bankDetails.accountName }} ·
              <span class="font-medium text-text-primary">{{ bankDetails.accountNumber }}</span>
            </p>
            <img
              v-if="hasBankDetails && !invoiceQrFailed"
              :src="financeApi.invoiceQrUrl(detail.id)"
              alt="Invoice payment QR code"
              class="mt-3 h-28 w-28 rounded border border-border-default"
              loading="lazy"
              @error="invoiceQrFailed = true"
            >
          </template>
        </section>

        <h3
          class="mt-6 text-label font-semibold uppercase tracking-wide text-text-secondary"
        >
          Payments
        </h3>
        <div
          v-if="detail.payments.length === 0"
          class="mt-2 text-body-sm text-text-secondary"
        >
          No payments recorded yet.
        </div>
        <ul class="mt-2 space-y-2">
          <li
            v-for="p in detail.payments"
            :key="p.id"
            class="rounded-md border border-border-default px-3 py-2 text-body-sm"
          >
            <div class="flex items-center justify-between gap-3">
              <p class="font-medium text-text-primary">
                {{ formatMoney(p.amount) }}
                <VcsStatusBadge :status="p.status" class="ml-2" />
              </p>
              <p class="text-caption text-text-secondary">
                {{ p.method.replace('_', ' ') }}
              </p>
            </div>
            <a
              v-if="p.receiptNumber"
              :href="`/api/v1/payments/${p.id}/receipt/download`"
              class="mt-1 inline-block text-caption font-medium text-brand-primary hover:underline"
            >
              Receipt {{ p.receiptNumber }} · Download PDF
            </a>
          </li>
        </ul>
      </div>
    </div>
  </div>
</template>
