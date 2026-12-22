<script setup lang="ts">
/**
 * The unified bill's rows (Phase 3b): rename, reorder, retire and set
 * the rules of each fee head, and price the options of option-priced
 * heads (uniform sizes, transport routes, hours of care).
 */
import { feeHeadsApi } from '~/services/billing'
import { formatApiError } from '~/utils/errors'
import { formatMoney, koboToNaira, parseNairaToKobo } from '~/shared/utils/money'
import { FEE_HEAD_SECTION_LABELS, FEE_HEAD_SECTION_ORDER } from '~/shared/utils/billing-policy'
import type { FeeHead, FeeHeadSection } from '~/shared/types'

const props = defineProps<{ canManage: boolean }>()
const emit = defineEmits<{ changed: [] }>()

const heads = ref<FeeHead[]>([])
const loading = ref(true)
const error = ref<string | null>(null)
const notice = ref<string | null>(null)
const busy = ref<string | null>(null)

const RULES: Record<FeeHeadSection, string> = {
  termly: 'Charged every term.',
  annual: 'Charged on a pupil’s first bill of the session.',
  one_off: 'Charged once, to new pupils only.',
  other: 'Charged each term to pupils signed up for it.',
}

async function load() {
  loading.value = true
  error.value = null
  try {
    heads.value = (await feeHeadsApi.list(props.canManage)).data
  } catch (e) {
    error.value = formatApiError(e)
  } finally {
    loading.value = false
  }
}
onMounted(load)

const grouped = computed(() =>
  FEE_HEAD_SECTION_ORDER.map((section) => ({
    section,
    label: FEE_HEAD_SECTION_LABELS[section],
    heads: heads.value
      .filter((h) => h.section === section)
      .sort((a, b) => a.sortOrder - b.sortOrder),
  })),
)

async function run(key: string, fn: () => Promise<unknown>, message?: string) {
  busy.value = key
  error.value = null
  notice.value = null
  try {
    await fn()
    await load()
    if (message) notice.value = message
    emit('changed')
  } catch (e) {
    error.value = formatApiError(e)
  } finally {
    busy.value = null
  }
}

function move(head: FeeHead, direction: -1 | 1) {
  const list = grouped.value.find((g) => g.section === head.section)?.heads ?? []
  const index = list.findIndex((h) => h.id === head.id)
  const other = list[index + direction]
  if (!other) return
  void run(`move-${head.id}`, async () => {
    // Swap positions; give distinct numbers if they were equal.
    const a = head.sortOrder === other.sortOrder ? other.sortOrder + direction : other.sortOrder
    await feeHeadsApi.update(head.id, { sortOrder: Math.max(0, a) })
    await feeHeadsApi.update(other.id, { sortOrder: head.sortOrder })
  })
}

// --- Edit a head ---------------------------------------------------------------
const editOpen = ref(false)
const editingId = ref<string | null>(null)
const form = reactive({
  name: '',
  section: 'termly' as FeeHeadSection,
  discountable: false,
  pricing: 'structure' as 'structure' | 'option',
  defaultQuantity: '1',
})

function openCreate(section: FeeHeadSection) {
  editingId.value = null
  Object.assign(form, {
    name: '',
    section,
    discountable: false,
    pricing: section === 'other' ? 'option' : 'structure',
    defaultQuantity: '1',
  })
  editOpen.value = true
}
function openEdit(head: FeeHead) {
  editingId.value = head.id
  Object.assign(form, {
    name: head.name,
    section: head.section,
    discountable: head.discountable,
    pricing: head.pricing,
    defaultQuantity: String(head.defaultQuantity),
  })
  editOpen.value = true
}
function saveHead() {
  const body = {
    name: form.name.trim(),
    section: form.section,
    discountable: form.discountable,
    pricing: form.pricing,
    defaultQuantity: Number(form.defaultQuantity) || 1,
  }
  void run(
    'save',
    async () => {
      if (editingId.value) await feeHeadsApi.update(editingId.value, body)
      else await feeHeadsApi.create(body)
      editOpen.value = false
    },
    'Bill row saved.',
  )
}
function toggleActive(head: FeeHead) {
  void run(
    `active-${head.id}`,
    () => feeHeadsApi.update(head.id, { isActive: !head.isActive }),
    head.isActive ? `“${head.name}” retired: it will not be billed.` : `“${head.name}” is back on the bill.`,
  )
}

// --- Options ----------------------------------------------------------------
const optionDraft = reactive<Record<string, { label: string; amount: string }>>({})
function draftFor(headId: string) {
  return (optionDraft[headId] ??= { label: '', amount: '' })
}
function addOption(head: FeeHead) {
  const draft = draftFor(head.id)
  void run(
    `opt-${head.id}`,
    async () => {
      await feeHeadsApi.addOption(head.id, {
        label: draft.label.trim(),
        amount: draft.amount ? parseNairaToKobo(draft.amount) : 0,
      })
      draft.label = ''
      draft.amount = ''
    },
  )
}
function repriceOption(head: FeeHead, optionId: string, current: number) {
  const value = window.prompt('New price (₦)', koboToNaira(current))
  if (value === null) return
  void run(`opt-${optionId}`, () =>
    feeHeadsApi.updateOption(head.id, optionId, { amount: parseNairaToKobo(value) }),
  )
}
function toggleOption(head: FeeHead, optionId: string, active: boolean) {
  void run(`opt-${optionId}`, () => feeHeadsApi.updateOption(head.id, optionId, { isActive: !active }))
}

const optionHint: Record<FeeHeadSection, string> = {
  termly: 'e.g. Package A',
  annual: 'e.g. Package A',
  one_off: 'e.g. Size 4',
  other: 'e.g. Route A, Zone 2 · or · 2 hours daily',
}
</script>

<template>
  <div class="space-y-6">
    <p class="text-body-sm text-text-secondary">
      These are the rows of the school’s termly bill, in the order they print. Prices for most rows are set per class in
      the fee structures; rows priced by option (uniform sizes, transport routes, hours of care) are priced here and
      chosen on each pupil’s page. Discounts apply only to rows marked “discount applies”.
    </p>
    <p v-if="error" role="alert" class="rounded-md bg-danger/10 p-3 text-body-sm text-danger">{{ error }}</p>
    <p v-if="notice" class="rounded-md bg-success/10 p-3 text-body-sm text-success">{{ notice }}</p>

    <VcsLoadingState v-if="loading && heads.length === 0" variant="rows" :count="4" label="Loading bill rows" />

    <VcsCard v-for="group in grouped" v-else :key="group.section" :title="group.label">
      <template #actions>
        <VcsButton v-if="canManage" variant="ghost" size="sm" @click="openCreate(group.section)">+ Add row</VcsButton>
      </template>
      <p class="mb-3 text-caption text-text-muted">{{ RULES[group.section] }}</p>
      <p v-if="group.heads.length === 0" class="text-body-sm text-text-muted">No rows yet.</p>
      <ul class="divide-y divide-border-default">
        <li v-for="(head, index) in group.heads" :key="head.id" class="py-3" :class="{ 'opacity-60': !head.isActive }">
          <div class="flex flex-wrap items-center justify-between gap-3">
            <div>
              <p class="font-medium text-text-primary">{{ head.name }}</p>
              <p class="text-caption text-text-muted">
                {{ head.pricing === 'option' ? 'Priced by option' : 'Priced in class fee structures' }}
                <span v-if="head.discountable"> · discount applies</span>
                <span v-if="head.defaultQuantity > 1"> · {{ head.defaultQuantity }} by default</span>
                <span v-if="!head.isActive"> · retired</span>
              </p>
            </div>
            <div v-if="canManage" class="flex flex-wrap gap-1">
              <VcsButton variant="ghost" size="sm" :disabled="index === 0 || busy !== null" :aria-label="`Move ${head.name} up`" @click="move(head, -1)">↑</VcsButton>
              <VcsButton variant="ghost" size="sm" :disabled="index === group.heads.length - 1 || busy !== null" :aria-label="`Move ${head.name} down`" @click="move(head, 1)">↓</VcsButton>
              <VcsButton variant="ghost" size="sm" @click="openEdit(head)">Edit</VcsButton>
              <VcsButton variant="ghost" size="sm" :loading="busy === `active-${head.id}`" @click="toggleActive(head)">
                {{ head.isActive ? 'Retire' : 'Restore' }}
              </VcsButton>
            </div>
          </div>

          <div v-if="head.pricing === 'option'" class="mt-3 rounded-md bg-surface-muted p-3">
            <p v-if="head.options.length === 0" class="text-body-sm text-text-muted">No options priced yet.</p>
            <ul v-else class="space-y-1 text-body-sm">
              <li v-for="option in head.options" :key="option.id" class="flex flex-wrap items-center justify-between gap-2">
                <span :class="{ 'text-text-muted line-through': !option.isActive }">{{ option.label }}</span>
                <span class="flex items-center gap-2">
                  <span class="tabular-nums">{{ formatMoney(option.amount) }}</span>
                  <template v-if="canManage">
                    <VcsButton variant="ghost" size="sm" @click="repriceOption(head, option.id, option.amount)">Price</VcsButton>
                    <VcsButton variant="ghost" size="sm" @click="toggleOption(head, option.id, option.isActive)">
                      {{ option.isActive ? 'Retire' : 'Restore' }}
                    </VcsButton>
                  </template>
                </span>
              </li>
            </ul>
            <form
              v-if="canManage && head.isActive"
              class="mt-3 grid gap-2 sm:grid-cols-[1fr_9rem_auto]"
              @submit.prevent="addOption(head)"
            >
              <input
                v-model="draftFor(head.id).label"
                :aria-label="`New option for ${head.name}`"
                :placeholder="optionHint[head.section]"
                required
                maxlength="120"
                class="rounded-md border border-border-strong bg-surface px-2 py-1.5 text-body-sm focus:border-brand-primary focus:outline-none focus:ring-2 focus:ring-brand-primary/25"
              >
              <input
                v-model="draftFor(head.id).amount"
                :aria-label="`Price for the new ${head.name} option`"
                inputmode="decimal"
                placeholder="Price (₦)"
                required
                class="rounded-md border border-border-strong bg-surface px-2 py-1.5 text-body-sm focus:border-brand-primary focus:outline-none focus:ring-2 focus:ring-brand-primary/25"
              >
              <VcsButton type="submit" size="sm" variant="secondary" :loading="busy === `opt-${head.id}`">Add option</VcsButton>
            </form>
          </div>
        </li>
      </ul>
    </VcsCard>

    <VcsModal :open="editOpen" :title="editingId ? 'Edit bill row' : 'New bill row'" @close="editOpen = false">
      <div class="space-y-4">
        <VcsInput v-model="form.name" label="Name" required :maxlength="150" />
        <VcsSelect
          v-model="form.section"
          label="Section"
          :options="FEE_HEAD_SECTION_ORDER.map((s) => ({ value: s, label: `${FEE_HEAD_SECTION_LABELS[s]} — ${RULES[s]}` }))"
        />
        <VcsSelect
          v-model="form.pricing"
          label="Priced"
          :options="[
            { value: 'structure', label: 'In the class fee structures' },
            { value: 'option', label: 'By option (sizes, routes, hours)' },
          ]"
        />
        <VcsInput
          v-if="form.pricing === 'option'"
          v-model="form.defaultQuantity"
          label="Default quantity"
          type="number"
          inputmode="numeric"
        />
        <label class="flex items-center gap-2 text-body-sm text-text-primary">
          <input v-model="form.discountable" type="checkbox" class="h-4 w-4 accent-brand-primary">
          Sibling discounts and scholarships apply to this row
        </label>
      </div>
      <template #footer>
        <VcsButton variant="secondary" @click="editOpen = false">Cancel</VcsButton>
        <VcsButton :loading="busy === 'save'" :disabled="!form.name.trim()" @click="saveHead">Save</VcsButton>
      </template>
    </VcsModal>
  </div>
</template>
