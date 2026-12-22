<script setup lang="ts">
/**
 * Staff view of one family's combined bill (Phase 3): choose the term,
 * print it, and record one payment for the whole family.
 */
import { useAuthStore } from '~/stores/auth'
import { academicsApi } from '~/services/academics'
import { billingApi } from '~/services/billing'
import { formatApiError } from '~/utils/errors'
import { formatMoney, parseNairaToKobo } from '~/shared/utils/money'
import { PAYMENT_METHODS } from '~/shared/schemas'
import type { FamilyPaymentResult, FamilyStatement, Term } from '~/shared/types'

definePageMeta({ layout: 'staff', permissions: ['families.view', 'invoices.view'] })

const route = useRoute()
const auth = useAuthStore()
const { settings } = useSchoolSettings()
const canRecord = computed(() => auth.can('payments.record'))
const canVerify = computed(() => auth.can('payments.verify'))

const familyId = computed(() => String(route.params.id ?? ''))
const statement = ref<FamilyStatement | null>(null)
const terms = ref<Term[]>([])
const termId = ref('')
const loading = ref(true)
const error = ref<string | null>(null)

async function load() {
  loading.value = true
  error.value = null
  try {
    statement.value = await billingApi.familyStatement(familyId.value, {
      termId: termId.value || undefined,
    })
    if (!termId.value && statement.value.termId) termId.value = statement.value.termId
    if (statement.value.sessionId && terms.value.length === 0) {
      terms.value = (await academicsApi.listTerms({ sessionId: statement.value.sessionId, perPage: 20 })).data
    }
  } catch (e) {
    error.value = formatApiError(e)
  } finally {
    loading.value = false
  }
}

watch(termId, (next, previous) => {
  if (previous !== '' && next !== previous) void load()
})
onMounted(load)

// --- Family payment -----------------------------------------------------------
const payOpen = ref(false)
const payBusy = ref(false)
const payError = ref<string | null>(null)
const payResult = ref<FamilyPaymentResult | null>(null)
const pay = reactive({
  amount: '',
  method: 'cash' as (typeof PAYMENT_METHODS)[number],
  providerReference: '',
  notes: '',
  verifyImmediately: true,
})
const methodOptions = PAYMENT_METHODS.map((m) => ({ value: m, label: m.replace('_', ' ') }))

function openPay() {
  payError.value = null
  payResult.value = null
  Object.assign(pay, {
    amount: '',
    method: 'cash',
    providerReference: '',
    notes: '',
    verifyImmediately: canVerify.value,
  })
  payOpen.value = true
}

async function submitPay() {
  payBusy.value = true
  payError.value = null
  try {
    payResult.value = await billingApi.recordFamilyPayment(familyId.value, {
      amount: pay.amount ? parseNairaToKobo(pay.amount) : 0,
      method: pay.method,
      providerReference: pay.providerReference || null,
      notes: pay.notes || null,
      verifyImmediately: pay.verifyImmediately,
    })
    await load()
  } catch (e) {
    payError.value = formatApiError(e)
  } finally {
    payBusy.value = false
  }
}

function print() {
  window.print()
}
// A one-child household is not a family: keep the wording plain.
const isFamily = computed(() => statement.value?.isFamily ?? true)
const pageTitle = computed(() => {
  const st = statement.value
  if (!st) return 'Bill'
  const only = st.children.length === 1 ? st.children[0] : undefined
  return `${st.isFamily || !only ? st.familyName : only.studentName} · bill`
})
</script>

<template>
  <div class="space-y-6">
    <div data-print-hide>
      <VcsPageHeader
        :title="pageTitle"
        :description="isFamily
          ? 'Every child’s charges for the term, balances brought forward and what the family owes.'
          : 'The term’s charges, balances brought forward and what is owed.'"
      >
        <template #breadcrumb>
          <NuxtLink :to="`/families?open=${familyId}`" class="text-body-sm text-brand-primary hover:underline">
            {{ isFamily ? '← Back to family' : '← Back to families' }}
          </NuxtLink>
        </template>
        <template #actions>
          <VcsButton variant="secondary" @click="print">Print</VcsButton>
          <VcsButton v-if="canRecord && statement" @click="openPay">{{ isFamily ? 'Record family payment' : 'Record payment' }}</VcsButton>
        </template>
      </VcsPageHeader>
      <div v-if="terms.length" class="mt-4 max-w-xs">
        <VcsSelect
          v-model="termId"
          label="Term"
          :options="terms.map((t) => ({ value: t.id, label: t.name }))"
        />
      </div>
    </div>

    <VcsCard v-if="loading && !statement">
      <VcsLoadingState variant="text" :count="6" label="Loading bill" />
    </VcsCard>
    <p v-else-if="error" role="alert" class="rounded-md bg-danger/10 p-4 text-body-sm text-danger">{{ error }}</p>
    <FamilyBill v-else-if="statement" :statement="statement" :school-name="settings.name" />

    <VcsModal :open="payOpen" :title="isFamily ? 'Record family payment' : 'Record payment'" @close="payOpen = false">
      <div class="space-y-4">
        <p v-if="payError" role="alert" class="rounded-md bg-danger/10 p-3 text-body-sm text-danger">{{ payError }}</p>
        <template v-if="payResult">
          <p class="rounded-md bg-success/10 p-3 text-body-sm text-success">
            Recorded {{ formatMoney(payResult.recordedKobo) }}
            {{ payResult.verified ? 'and confirmed' : 'as pending — confirm it on the Payments page' }}.
          </p>
          <ul class="divide-y divide-border-default text-body-sm">
            <li v-for="a in payResult.allocations" :key="a.invoiceId" class="flex justify-between gap-3 py-2">
              <span>{{ a.studentName }} · {{ a.invoiceNumber }}<span v-if="a.paymentReference" class="text-text-muted"> · {{ a.paymentReference }}</span></span>
              <span :class="a.error ? 'text-danger' : ''">{{ a.error ?? formatMoney(a.amountKobo) }}</span>
            </li>
          </ul>
          <p v-if="!payResult.complete" class="text-body-sm text-danger">
            Not all of the payment could be recorded. The lines above show what was saved.
          </p>
        </template>
        <template v-else>
          <p class="text-body-sm text-text-secondary">
            The payment is applied to the oldest unpaid bills first<span v-if="isFamily">, across all the children</span>.
            <span v-if="statement"> {{ isFamily ? 'The family owes' : 'Owed:' }} {{ formatMoney(statement.totals.balanceKobo) }}.</span>
          </p>
          <div class="grid gap-4 sm:grid-cols-2">
            <VcsInput v-model="pay.amount" label="Amount (₦)" inputmode="decimal" required />
            <VcsSelect v-model="pay.method" label="Method" :options="methodOptions" />
          </div>
          <VcsInput v-model="pay.providerReference" label="Bank or teller reference" :maxlength="255" />
          <VcsInput v-model="pay.notes" label="Notes" :maxlength="2000" />
          <label v-if="canVerify" class="flex items-center gap-2 text-body-sm text-text-primary">
            <input v-model="pay.verifyImmediately" type="checkbox" class="h-4 w-4 accent-brand-primary">
            Money received — confirm now and issue receipts
          </label>
        </template>
      </div>
      <template #footer>
        <VcsButton variant="secondary" @click="payOpen = false">{{ payResult ? 'Close' : 'Cancel' }}</VcsButton>
        <VcsButton v-if="!payResult" :loading="payBusy" @click="submitPay">Record payment</VcsButton>
      </template>
    </VcsModal>
  </div>
</template>
