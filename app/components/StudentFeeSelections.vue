<script setup lang="ts">
/**
 * A pupil's sizes and services (Phase 3b): uniform, sports wear and
 * cardigan sizes for new pupils, and sign-ups for transport, after-school
 * care and weekend lectures. Term billing reads these; "Bill what's due"
 * charges anything recorded after the term bill went out.
 */
import { useAuthStore } from '~/stores/auth'
import { academicsApi } from '~/services/academics'
import { feeHeadsApi } from '~/services/billing'
import { formatApiError } from '~/utils/errors'
import { formatMoney } from '~/shared/utils/money'
import { FEE_HEAD_SECTION_LABELS } from '~/shared/utils/billing-policy'
import type { BillingRunResult, FeeHead, StudentFeeSelection } from '~/shared/types'

const props = defineProps<{ studentId: string }>()

const auth = useAuthStore()
const canBill = computed(() => auth.can('invoices.create'))
const canIssue = computed(() => auth.can('invoices.update'))

const heads = ref<FeeHead[]>([])
const selections = ref<StudentFeeSelection[]>([])
const loading = ref(true)
const error = ref<string | null>(null)
const notice = ref<string | null>(null)
const busy = ref<string | null>(null)
const drafts = reactive<Record<string, { optionId: string; quantity: string; notes: string }>>({})

const optionHeads = computed(() => heads.value.filter((h) => h.pricing === 'option' && h.options.length > 0))
const unpriced = computed(() => heads.value.filter((h) => h.pricing === 'option' && h.options.length === 0))

function syncDrafts() {
  for (const head of optionHeads.value) {
    const chosen = selections.value.find((s) => s.feeHeadId === head.id)
    drafts[head.id] = {
      optionId: chosen?.optionId ?? '',
      quantity: String(chosen?.quantity ?? head.defaultQuantity),
      notes: chosen?.notes ?? '',
    }
  }
}

async function load() {
  loading.value = true
  error.value = null
  try {
    const [h, s] = await Promise.all([feeHeadsApi.list(), feeHeadsApi.selections(props.studentId)])
    heads.value = h.data
    selections.value = s.data
    syncDrafts()
  } catch (e) {
    error.value = formatApiError(e)
  } finally {
    loading.value = false
  }
}
onMounted(load)

function chosen(headId: string) {
  return selections.value.find((s) => s.feeHeadId === headId)
}

async function save(head: FeeHead) {
  const draft = drafts[head.id]
  if (!draft?.optionId) return
  busy.value = head.id
  error.value = null
  notice.value = null
  try {
    selections.value = (
      await feeHeadsApi.saveSelection(props.studentId, {
        feeHeadId: head.id,
        optionId: draft.optionId,
        quantity: Number(draft.quantity) || head.defaultQuantity,
        notes: draft.notes.trim() || null,
      })
    ).data
    syncDrafts()
    notice.value = `${head.name} saved.`
  } catch (e) {
    error.value = formatApiError(e)
  } finally {
    busy.value = null
  }
}

async function remove(head: FeeHead) {
  if (!confirm(head.section === 'other' ? `Stop ${head.name} for this pupil from the next bill?` : `Clear the ${head.name} size?`)) return
  busy.value = head.id
  error.value = null
  notice.value = null
  try {
    selections.value = (await feeHeadsApi.removeSelection(props.studentId, head.id)).data
    syncDrafts()
    notice.value = head.section === 'other' ? `${head.name} stopped.` : `${head.name} cleared.`
  } catch (e) {
    error.value = formatApiError(e)
  } finally {
    busy.value = null
  }
}

// --- Bill what's due now -------------------------------------------------------
const preview = ref<BillingRunResult | null>(null)
const period = ref<{ sessionId: string; termId: string } | null>(null)

function today() {
  const d = new Date()
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

async function previewExtras() {
  busy.value = 'bill'
  error.value = null
  notice.value = null
  try {
    if (!period.value) {
      const session = await academicsApi.currentSession()
      const terms = (await academicsApi.listTerms({ sessionId: session.id, perPage: 20 })).data
      const term = terms.find((t) => t.isCurrent) ?? terms[0]
      if (!term) throw new Error('Set up the current term first.')
      period.value = { sessionId: session.id, termId: term.id }
    }
    preview.value = await feeHeadsApi.billExtras(props.studentId, {
      ...period.value,
      issueDate: today(),
      dryRun: true,
    })
  } catch (e) {
    error.value = formatApiError(e)
  } finally {
    busy.value = null
  }
}

async function confirmExtras() {
  if (!period.value) return
  busy.value = 'bill'
  error.value = null
  try {
    const result = await feeHeadsApi.billExtras(props.studentId, {
      ...period.value,
      issueDate: today(),
      issue: canIssue.value,
    })
    const invoice = result.created[0]
    notice.value = invoice
      ? `Billed ${formatMoney(result.totalKobo)} on ${invoice.invoiceNumber}${canIssue.value ? '' : ' (draft)'}.`
      : 'Nothing was due.'
    preview.value = null
  } catch (e) {
    error.value = formatApiError(e)
  } finally {
    busy.value = null
  }
}
</script>

<template>
  <VcsCard title="Sizes and services">
    <template v-if="canBill" #actions>
      <VcsButton variant="secondary" size="sm" :loading="busy === 'bill' && !preview" @click="previewExtras">
        Bill what’s due
      </VcsButton>
    </template>
    <div class="space-y-4">
      <p class="text-body-sm text-text-secondary">
        Uniform sizes are billed once on a new pupil’s first bill. Services are billed every term until stopped.
      </p>
      <p v-if="error" role="alert" class="rounded-md bg-danger/10 p-3 text-body-sm text-danger">{{ error }}</p>
      <p v-if="notice" class="rounded-md bg-success/10 p-3 text-body-sm text-success">{{ notice }}</p>

      <div v-if="preview" class="space-y-2 rounded-md border border-border-default p-3 text-body-sm">
        <template v-if="preview.created.length">
          <p class="font-medium text-text-primary">To bill now: {{ formatMoney(preview.totalKobo) }}</p>
          <ul class="space-y-0.5">
            <li v-for="(line, i) in preview.created[0]?.lines ?? []" :key="i" class="flex justify-between gap-3">
              <span>{{ line.description }}</span><span class="tabular-nums">{{ formatMoney(line.amountKobo) }}</span>
            </li>
          </ul>
          <div class="flex gap-2 pt-1">
            <VcsButton size="sm" :loading="busy === 'bill'" @click="confirmExtras">
              {{ canIssue ? 'Create and issue' : 'Create draft' }}
            </VcsButton>
            <VcsButton size="sm" variant="secondary" @click="preview = null">Cancel</VcsButton>
          </div>
        </template>
        <template v-else>
          <p class="text-text-secondary">{{ preview.skipped[0]?.reason ?? 'Nothing is due.' }}</p>
          <VcsButton size="sm" variant="secondary" @click="preview = null">Close</VcsButton>
        </template>
        <p v-for="w in preview.created[0]?.warnings ?? preview.skipped[0]?.warnings ?? []" :key="w" class="text-caption text-warning">{{ w }}</p>
      </div>

      <VcsLoadingState v-if="loading" variant="text" :count="3" label="Loading sizes and services" />
      <ul v-else class="divide-y divide-border-default">
        <li v-for="head in optionHeads" :key="head.id" class="grid gap-3 py-3 sm:grid-cols-[1fr_14rem_5rem_auto] sm:items-end">
          <div>
            <p class="font-medium text-text-primary">{{ head.name }}</p>
            <p class="text-caption text-text-muted">
              {{ FEE_HEAD_SECTION_LABELS[head.section] }}
              <span v-if="chosen(head.id)"> · now {{ chosen(head.id)!.optionLabel }} × {{ chosen(head.id)!.quantity }}
                ({{ formatMoney(chosen(head.id)!.optionAmount * chosen(head.id)!.quantity) }})</span>
              <span v-if="chosen(head.id) && !chosen(head.id)!.optionActive" class="text-warning"> · option retired, choose another</span>
            </p>
          </div>
          <VcsSelect
            v-if="drafts[head.id]"
            v-model="drafts[head.id]!.optionId"
            :label="head.section === 'one_off' ? 'Size' : 'Option'"
            :options="[
              { value: '', label: head.section === 'other' ? 'Not signed up' : 'Not recorded' },
              ...head.options.map((o) => ({ value: o.id, label: `${o.label} · ${formatMoney(o.amount)}` })),
            ]"
          />
          <VcsInput
            v-if="drafts[head.id]"
            v-model="drafts[head.id]!.quantity"
            label="Qty"
            type="number"
            inputmode="numeric"
          />
          <div class="flex gap-2">
            <VcsButton size="sm" :disabled="!drafts[head.id]?.optionId" :loading="busy === head.id" @click="save(head)">Save</VcsButton>
            <VcsButton v-if="chosen(head.id)" size="sm" variant="ghost" @click="remove(head)">
              {{ head.section === 'other' ? 'Stop' : 'Clear' }}
            </VcsButton>
          </div>
        </li>
      </ul>
      <p v-if="!loading && unpriced.length" class="text-caption text-text-muted">
        Not priced yet: {{ unpriced.map((h) => h.name).join(', ') }}. Set prices under Fees → Bill rows.
      </p>
    </div>
  </VcsCard>
</template>
