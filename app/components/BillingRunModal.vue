<script setup lang="ts">
/**
 * Bulk billing (Phase 3): bill a term for whole classes, or raise a
 * one-off charge / opening balance. Always previews first; the bursar
 * confirms the preview before anything is written.
 */
import { academicsApi } from '~/services/academics'
import { billingApi, feeHeadsApi } from '~/services/billing'
import { formatApiError } from '~/utils/errors'
import { formatMoney, parseNairaToKobo } from '~/shared/utils/money'
import { FEE_HEAD_SECTION_LABELS } from '~/shared/utils/billing-policy'
import type {
  AcademicSession,
  BillingRunResult,
  FeeHead,
  SchoolClass,
  Term,
} from '~/shared/types'

const props = defineProps<{
  open: boolean
  mode: 'term' | 'charge'
  sessions: AcademicSession[]
  classes: SchoolClass[]
  defaultSessionId?: string
  canIssue: boolean
}>()
const emit = defineEmits<{ close: []; done: [] }>()

// The school's local calendar date, not the UTC one.
const today = () => {
  const d = new Date()
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}
const form = reactive({
  sessionId: '',
  termId: '',
  classIds: [] as string[],
  issueDate: today(),
  dueDate: '',
  issue: true,
  description: '',
  amount: '',
  quantity: '1',
  kind: 'charge' as 'charge' | 'opening_balance',
  feeHeadId: '',
})
const feeHeads = ref<FeeHead[]>([])
const headOptions = computed(() => [
  { value: '', label: 'No bill row (prints under Others)' },
  ...feeHeads.value
    .filter((h) => h.pricing === 'structure')
    .map((h) => ({ value: h.id, label: `${h.name} · ${FEE_HEAD_SECTION_LABELS[h.section]}` })),
])
watch(
  () => form.feeHeadId,
  (id) => {
    const head = feeHeads.value.find((h) => h.id === id)
    if (head && !form.description.trim()) form.description = head.name
  },
)
const terms = ref<Term[]>([])
const busy = ref(false)
const error = ref<string | null>(null)
const preview = ref<BillingRunResult | null>(null)
const result = ref<BillingRunResult | null>(null)

const title = computed(() =>
  props.mode === 'term' ? 'Bill a term' : 'Add a one-off charge or opening balance',
)

async function loadTerms() {
  terms.value = form.sessionId
    ? (await academicsApi.listTerms({ sessionId: form.sessionId, perPage: 20 })).data
    : []
  if (!terms.value.some((t) => t.id === form.termId)) {
    form.termId = terms.value.find((t) => t.isCurrent)?.id ?? (props.mode === 'term' ? terms.value[0]?.id ?? '' : '')
  }
}

watch(
  () => props.open,
  async (open) => {
    if (!open) return
    preview.value = null
    result.value = null
    error.value = null
    Object.assign(form, {
      sessionId:
        props.defaultSessionId ||
        props.sessions.find((s) => s.isCurrent)?.id ||
        props.sessions[0]?.id ||
        '',
      termId: '',
      classIds: [],
      issueDate: today(),
      dueDate: '',
      issue: props.canIssue,
      description: '',
      amount: '',
      quantity: '1',
      kind: 'charge',
      feeHeadId: '',
    })
    if (props.mode === 'charge' && feeHeads.value.length === 0) {
      feeHeads.value = (await feeHeadsApi.list().catch(() => ({ data: [] as FeeHead[] }))).data
    }
    await loadTerms().catch((e) => (error.value = formatApiError(e)))
  },
)
watch(() => form.sessionId, () => void loadTerms())
watch(
  () => [form.termId, form.classIds.join(','), form.amount, form.description, form.kind],
  () => {
    // Any change invalidates the preview.
    preview.value = null
  },
)

function toggleClass(id: string) {
  form.classIds = form.classIds.includes(id)
    ? form.classIds.filter((c) => c !== id)
    : [...form.classIds, id]
}

function payload(dryRun: boolean) {
  const base = {
    sessionId: form.sessionId,
    classIds: form.classIds,
    issueDate: form.issueDate,
    dueDate: form.dueDate || null,
    issue: form.issue,
    dryRun,
  }
  return base
}

async function run(dryRun: boolean) {
  busy.value = true
  error.value = null
  try {
    let res: BillingRunResult
    if (props.mode === 'term') {
      if (!form.termId) throw new Error('Choose a term.')
      res = await billingApi.billTerm({ ...payload(dryRun), termId: form.termId })
    } else {
      if (form.classIds.length === 0) throw new Error('Choose at least one class.')
      res = await billingApi.addCharge({
        ...payload(dryRun),
        termId: form.termId || null,
        kind: form.kind,
        feeHeadId: form.kind === 'charge' ? form.feeHeadId || null : null,
        description: form.description.trim(),
        unitAmount: form.amount ? parseNairaToKobo(form.amount) : 0,
        quantity: Number(form.quantity) || 1,
      })
    }
    if (dryRun) {
      preview.value = res
    } else {
      result.value = res
      preview.value = null
      emit('done')
    }
  } catch (e) {
    error.value = formatApiError(e)
  } finally {
    busy.value = false
  }
}

const shown = computed(() => result.value ?? preview.value)
const sectionLabel = FEE_HEAD_SECTION_LABELS
const warningCount = computed(() =>
  (shown.value?.created ?? []).filter((r) => r.warnings?.length).length,
)
</script>

<template>
  <VcsModal :open="open" :title="title" size="lg" @close="emit('close')">
    <div class="space-y-5">
      <p v-if="error" role="alert" class="rounded-md bg-danger/10 p-3 text-body-sm text-danger">{{ error }}</p>

      <template v-if="!result">
        <p class="text-body-sm text-text-secondary">
          <template v-if="mode === 'term'">
            Raises one term-fees invoice per pupil from the approved fee structures for each class.
            Pupils already billed for the term are skipped, so you can run this again safely.
            Unpaid balances from earlier terms stay on their invoices and appear on the family bill as brought forward.
          </template>
          <template v-else>
            For uniforms, books, PTA levy, excursions, or a balance owed from before the system was used.
            Sibling and scholarship discounts do not apply. Pupils already given the same charge this term are skipped.
          </template>
        </p>

        <div class="grid gap-4 sm:grid-cols-2">
          <VcsSelect
            v-model="form.sessionId"
            label="Session"
            :options="sessions.map((s) => ({ value: s.id, label: s.name }))"
          />
          <VcsSelect
            v-model="form.termId"
            label="Term"
            :options="[
              ...(mode === 'charge' ? [{ value: '', label: 'No particular term' }] : []),
              ...terms.map((t) => ({ value: t.id, label: t.name })),
            ]"
          />
        </div>

        <div v-if="mode === 'charge'" class="space-y-4">
          <VcsSelect
            v-model="form.kind"
            label="Type"
            :options="[
              { value: 'charge', label: 'One-off charge' },
              { value: 'opening_balance', label: 'Opening balance brought forward' },
            ]"
          />
          <VcsSelect v-if="form.kind === 'charge'" v-model="form.feeHeadId" label="Bill row" :options="headOptions" />
          <div class="grid gap-4 sm:grid-cols-[1fr_10rem_6rem]">
            <VcsInput
              v-model="form.description"
              label="Description"
              :placeholder="form.kind === 'opening_balance' ? 'Balance from 2025/2026' : 'PTA levy'"
              required
              :maxlength="255"
            />
            <VcsInput v-model="form.amount" label="Amount (₦)" inputmode="decimal" required />
            <VcsInput v-model="form.quantity" label="Quantity" type="number" inputmode="numeric" />
          </div>
        </div>

        <fieldset>
          <legend class="mb-2 text-body-sm font-semibold text-text-primary">
            Classes <span class="font-normal text-text-muted">{{ mode === 'term' ? '(none ticked = every class)' : '' }}</span>
          </legend>
          <div class="flex flex-wrap gap-2">
            <button
              v-for="c in classes"
              :key="c.id"
              type="button"
              class="rounded-full border px-3 py-1 text-body-sm"
              :class="form.classIds.includes(c.id)
                ? 'border-brand-primary bg-brand-primary text-white'
                : 'border-border-default text-text-secondary hover:text-text-primary'"
              :aria-pressed="form.classIds.includes(c.id)"
              @click="toggleClass(c.id)"
            >
              {{ c.name }}
            </button>
          </div>
        </fieldset>

        <div class="grid gap-4 sm:grid-cols-3">
          <VcsInput v-model="form.issueDate" label="Invoice date" type="date" required />
          <VcsInput
            v-model="form.dueDate"
            label="Due date"
            type="date"
            :description="mode === 'term' ? 'Leave blank for two weeks after the term starts.' : undefined"
          />
          <label v-if="canIssue" class="flex items-center gap-2 pt-7 text-body-sm text-text-primary">
            <input v-model="form.issue" type="checkbox" class="h-4 w-4 accent-brand-primary">
            Issue straight away
          </label>
        </div>
      </template>

      <section v-if="shown" class="space-y-3">
        <div
          class="rounded-md p-3 text-body-sm"
          :class="result ? 'bg-success/10 text-success' : 'bg-surface-muted text-text-primary'"
        >
          <template v-if="result">
            Done: {{ result.created.length }} invoice(s) {{ form.issue ? 'issued' : 'saved as drafts' }}, totalling
            {{ formatMoney(result.totalKobo) }}.
          </template>
          <template v-else>
            Preview: {{ shown.created.length }} pupil(s) will be billed, {{ formatMoney(shown.totalKobo) }} before any discounts.
          </template>
          <span v-if="shown.dueDate"> Due {{ shown.dueDate }}.</span>
          <span v-if="shown.skipped.length"> {{ shown.skipped.length }} skipped.</span>
          <span v-if="shown.failed.length" class="text-danger"> {{ shown.failed.length }} failed.</span>
          <span v-if="warningCount" class="text-warning"> {{ warningCount }} with items left off (see below).</span>
        </div>
        <div class="max-h-72 overflow-y-auto rounded-md border border-border-default">
          <table class="w-full text-body-sm">
            <thead class="sticky top-0 bg-surface-muted text-left text-caption uppercase text-text-muted">
              <tr>
                <th class="px-3 py-2">Pupil</th>
                <th class="px-3 py-2">Class</th>
                <th class="px-3 py-2 text-right">Amount</th>
                <th class="px-3 py-2">Result</th>
              </tr>
            </thead>
            <tbody class="divide-y divide-border-default">
              <tr v-for="row in shown.created" :key="`c-${row.studentId}`" class="align-top">
                <td class="px-3 py-2">
                  {{ row.studentName }} <span class="text-text-muted">{{ row.admissionNumber }}</span>
                  <details v-if="row.lines?.length" class="mt-1 text-caption text-text-secondary">
                    <summary class="cursor-pointer text-brand-primary">{{ row.lines.length }} item(s)</summary>
                    <ul class="mt-1 space-y-0.5">
                      <li v-for="(line, i) in row.lines" :key="i" class="flex justify-between gap-3">
                        <span>{{ line.description }}<span v-if="line.section" class="text-text-muted"> · {{ sectionLabel[line.section] }}</span></span>
                        <span class="tabular-nums">{{ formatMoney(line.amountKobo) }}</span>
                      </li>
                    </ul>
                  </details>
                  <p v-for="w in row.warnings ?? []" :key="w" class="mt-1 text-caption text-warning">{{ w }}</p>
                </td>
                <td class="px-3 py-2">{{ row.className || '—' }}</td>
                <td class="px-3 py-2 text-right">{{ formatMoney(row.totalKobo) }}</td>
                <td class="px-3 py-2 text-text-secondary">{{ row.invoiceNumber ?? 'Will be billed' }}</td>
              </tr>
              <tr v-for="row in shown.skipped" :key="`s-${row.studentId}`" class="text-text-muted">
                <td class="px-3 py-2">{{ row.studentName }}</td>
                <td class="px-3 py-2">{{ row.className || '—' }}</td>
                <td class="px-3 py-2 text-right">—</td>
                <td class="px-3 py-2">{{ row.reason }}</td>
              </tr>
              <tr v-for="row in shown.failed" :key="`f-${row.studentId}`" class="text-danger">
                <td class="px-3 py-2">{{ row.studentName }}</td>
                <td class="px-3 py-2">{{ row.className || '—' }}</td>
                <td class="px-3 py-2 text-right">{{ formatMoney(row.totalKobo) }}</td>
                <td class="px-3 py-2">{{ row.reason }}</td>
              </tr>
            </tbody>
          </table>
        </div>
      </section>
    </div>
    <template #footer>
      <VcsButton variant="secondary" @click="emit('close')">{{ result ? 'Close' : 'Cancel' }}</VcsButton>
      <template v-if="!result">
        <VcsButton v-if="!preview" :loading="busy" @click="run(true)">Preview</VcsButton>
        <VcsButton
          v-else
          :loading="busy"
          :disabled="preview.created.length === 0"
          @click="run(false)"
        >
          {{ form.issue ? 'Create and issue' : 'Create drafts' }} ({{ preview.created.length }})
        </VcsButton>
      </template>
    </template>
  </VcsModal>
</template>
