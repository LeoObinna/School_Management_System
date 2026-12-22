<script setup lang="ts">
import { useAuthStore } from '~/stores/auth'
import { academicsApi } from '~/services/academics'
import { financeApi } from '~/services/finance'
import { feeHeadsApi } from '~/services/billing'
import { FEE_HEAD_SECTION_LABELS } from '~/shared/utils/billing-policy'
import { formatApiError } from '~/utils/errors'
import {
  formatMoney,
  koboToNaira,
  parseNairaToKobo,
} from '~/shared/utils/money'
import type {
  AcademicSession,
  FeeItem,
  FeeStructureDetail,
  FeeHead,
  SchoolClass,
  Term,
} from '~/shared/types'
import type { FeeItemInput } from '~/shared/schemas'

definePageMeta({ layout: 'staff', permissions: ['fees.view'] })

const auth = useAuthStore()
const canManage = computed(() => auth.can('fees.manage_structure'))
const canApprove = computed(() => auth.can('fees.approve'))

// --- Reference data --------------------------------------------------------
const loading = ref(false)
const loadError = ref<string | null>(null)
const saveNotice = ref<string | null>(null)
const structures = ref<FeeStructureDetail[]>([])
const sessions = ref<AcademicSession[]>([])
const classes = ref<SchoolClass[]>([])
const sessionTerms = ref<Term[]>([])
const view = ref<'structures' | 'heads'>('structures')

// Bill rows (Phase 3b): each fee item is charged under one of them.
const feeHeads = ref<FeeHead[]>([])
async function loadHeads() {
  feeHeads.value = (await feeHeadsApi.list()).data
}
const headOptions = computed(() => [
  { value: '', label: 'No bill row (charged every term)' },
  ...feeHeads.value
    .filter((h) => h.pricing === 'structure')
    .map((h) => ({ value: h.id, label: `${h.name} · ${FEE_HEAD_SECTION_LABELS[h.section]}` })),
])
function headName(id: string | null) {
  if (!id) return null
  return feeHeads.value.find((h) => h.id === id)?.name ?? null
}
function onHeadChosen(item: ItemDraft) {
  const head = feeHeads.value.find((h) => h.id === item.feeHeadId)
  if (head && !item.name.trim()) item.name = head.name
}
const sessionFilter = ref('')

async function loadTerms() {
  sessionTerms.value = sessionFilter.value
    ? (await academicsApi.listTerms({ sessionId: sessionFilter.value, perPage: 20 })).data
    : []
}

function termName(id: string | null) {
  if (!id) return 'Every term'
  return sessionTerms.value.find((t) => t.id === id)?.name ?? 'One term'
}

async function loadBase() {
  const [sessPage, classPage] = await Promise.all([
    academicsApi.listSessions({ perPage: 100 }),
    academicsApi.listClasses({ perPage: 100 }),
  ])
  sessions.value = sessPage.data
  classes.value = classPage.data
  sessionFilter.value =
    sessions.value.find((s) => s.isCurrent)?.id ?? sessions.value[0]?.id ?? ''
}

async function loadStructures() {
  loading.value = true
  loadError.value = null
  try {
    const res = await financeApi.listFeeStructures({
      sessionId: sessionFilter.value || undefined,
      perPage: 100,
    })
    structures.value = res.data
  } catch (e) {
    loadError.value = formatApiError(e)
  } finally {
    loading.value = false
  }
}

watch(sessionFilter, () => {
  void loadStructures()
  void loadTerms().catch(() => undefined)
})
onMounted(async () => {
  try {
    await loadBase()
    await Promise.all([loadStructures(), loadTerms(), loadHeads()])
  } catch (e) {
    loadError.value = formatApiError(e)
  }
})

function className(id: string | null) {
  if (!id) return 'All classes'
  return classes.value.find((c) => c.id === id)?.name ?? '—'
}

// --- Create / edit structure ----------------------------------------------
const editOpen = ref(false)
const saving = ref(false)
const formError = ref<string | null>(null)
const editingId = ref<string | null>(null)

interface ItemDraft {
  name: string
  amount: string
  isOptional: boolean
  dueDate: string
  description: string
  feeHeadId: string
}

const form = reactive({
  name: '',
  classId: '' as string,
  termId: '' as string,
  description: '',
  isActive: true,
  items: [] as ItemDraft[],
})

function blankItem(): ItemDraft {
  return { name: '', amount: '', isOptional: false, dueDate: '', description: '', feeHeadId: '' }
}

function openCreate() {
  editingId.value = null
  saveNotice.value = null
  Object.assign(form, {
    name: '',
    classId: '',
    termId: '',
    description: '',
    isActive: true,
    items: [blankItem()],
  })
  formError.value = null
  editOpen.value = true
}

function openEdit(s: FeeStructureDetail) {
  editingId.value = s.id
  saveNotice.value = null
  Object.assign(form, {
    name: s.name,
    classId: s.classId ?? '',
    termId: s.termId ?? '',
    description: s.description ?? '',
    isActive: s.isActive,
    items:
      s.items.length > 0
        ? s.items.map((i) => ({
            name: i.name,
            amount: koboToNaira(i.amount),
            isOptional: i.isOptional,
            dueDate: i.dueDate ?? '',
            description: i.description ?? '',
            feeHeadId: i.feeHeadId ?? '',
          }))
        : [blankItem()],
  })
  formError.value = null
  editOpen.value = true
}

function addItemRow() {
  form.items.push(blankItem())
}
function removeItemRow(index: number) {
  form.items.splice(index, 1)
}

async function submitForm() {
  const items = form.items
    .filter((i) => i.name.trim())
    .map((i): FeeItemInput => ({
      name: i.name.trim(),
      amount: i.amount ? parseNairaToKobo(i.amount) : 0,
      isOptional: i.isOptional,
      dueDate: i.dueDate || null,
      description: i.description.trim() || null,
      feeHeadId: i.feeHeadId || null,
    }))
  if (items.length === 0) {
    formError.value = 'Add at least one fee item.'
    return
  }
  saving.value = true
  formError.value = null
  const payload = {
    sessionId: sessionFilter.value,
    classId: form.classId || null,
    termId: form.termId || null,
    name: form.name.trim(),
    description: form.description.trim() || null,
    isActive: form.isActive,
    items,
  }
  try {
    const saved = editingId.value
      ? await financeApi.updateFeeStructure(editingId.value, payload)
      : await financeApi.createFeeStructure(payload)
    editOpen.value = false
    saveNotice.value =
      saved.approvalStatus === 'approved'
        ? null
        : 'Saved and submitted for owner approval.'
    await loadStructures()
  } catch (e) {
    formError.value = formatApiError(e)
  } finally {
    saving.value = false
  }
}

// --- Single-item management (within an existing structure) ----------------
const itemModalOpen = ref(false)
const itemModalStructureId = ref('')
const itemEditingId = ref<string | null>(null)
const itemSaving = ref(false)
const itemForm = reactive({
  name: '',
  amount: '',
  isOptional: false,
  dueDate: '',
  description: '',
  feeHeadId: '',
})

function openAddItem(s: FeeStructureDetail) {
  itemModalStructureId.value = s.id
  itemEditingId.value = null
  Object.assign(itemForm, {
    name: '',
    amount: '',
    isOptional: false,
    dueDate: '',
    description: '',
    feeHeadId: '',
  })
  itemModalOpen.value = true
}

function openEditItem(s: FeeStructureDetail, item: FeeItem) {
  itemModalStructureId.value = s.id
  itemEditingId.value = item.id
  Object.assign(itemForm, {
    name: item.name,
    amount: koboToNaira(item.amount),
    isOptional: item.isOptional,
    dueDate: item.dueDate ?? '',
    description: item.description ?? '',
    feeHeadId: item.feeHeadId ?? '',
  })
  itemModalOpen.value = true
}

async function submitItem() {
  itemSaving.value = true
  try {
    const body: FeeItemInput = {
      name: itemForm.name.trim(),
      amount: parseNairaToKobo(itemForm.amount),
      isOptional: itemForm.isOptional,
      dueDate: itemForm.dueDate || null,
      description: itemForm.description.trim() || null,
      feeHeadId: itemForm.feeHeadId || null,
    }
    if (itemEditingId.value) {
      await financeApi.updateFeeItem(
        itemModalStructureId.value,
        itemEditingId.value,
        body,
      )
    } else {
      await financeApi.addFeeItem(itemModalStructureId.value, body)
    }
    itemModalOpen.value = false
    await loadStructures()
  } catch (e) {
    loadError.value = formatApiError(e)
  } finally {
    itemSaving.value = false
  }
}

async function removeItem(s: FeeStructureDetail, item: FeeItem) {
  if (!confirm(`Remove fee item "${item.name}"?`)) return
  try {
    await financeApi.deleteFeeItem(s.id, item.id)
    saveNotice.value = canApprove.value
      ? null
      : 'Saved and submitted for owner approval.'
    await loadStructures()
  } catch (e) {
    loadError.value = formatApiError(e)
  }
}

// --- Owner approval -------------------------------------------------------
const approvalBusy = ref<string | null>(null)

async function approveStructure(s: FeeStructureDetail) {
  approvalBusy.value = s.id
  try {
    await financeApi.approveFeeStructure(s.id)
    await loadStructures()
  } catch (e) {
    loadError.value = formatApiError(e)
  } finally {
    approvalBusy.value = null
  }
}

async function rejectStructure(s: FeeStructureDetail) {
  const reason = window.prompt(`Reason for rejecting "${s.name}"?`)
  if (!reason?.trim()) return
  approvalBusy.value = s.id
  try {
    await financeApi.rejectFeeStructure(s.id, reason.trim())
    await loadStructures()
  } catch (e) {
    loadError.value = formatApiError(e)
  } finally {
    approvalBusy.value = null
  }
}
</script>

<template>
  <div class="space-y-6">
    <VcsPageHeader
      title="Fee structures"
      description="Templates of fees charged per session and class. Changes need owner approval before invoices can use them."
    >
      <template #actions>
        <VcsButton v-if="canManage" @click="openCreate">
          New structure
        </VcsButton>
      </template>
    </VcsPageHeader>

    <div class="inline-flex rounded-md border border-border-default p-1" role="group" aria-label="Fees view">
      <button
        v-for="tab in [{ value: 'structures', label: 'Fee structures' }, { value: 'heads', label: 'Bill rows' }] as const"
        :key="tab.value"
        type="button"
        class="rounded px-3 py-1.5 text-body-sm"
        :class="view === tab.value ? 'bg-brand-primary text-white' : 'text-text-secondary hover:text-text-primary'"
        :aria-pressed="view === tab.value"
        @click="view = tab.value"
      >
        {{ tab.label }}
      </button>
    </div>

    <FeeHeadsManager v-if="view === 'heads'" :can-manage="canManage" @changed="loadHeads" />

    <template v-else>
    <VcsCard flush>
      <div class="p-4">
        <div class="sm:max-w-xs">
          <VcsSelect
            v-model="sessionFilter"
            label="Session"
            :options="sessions.map((s) => ({ value: s.id, label: s.name }))"
          />
        </div>
      </div>
    </VcsCard>

    <VcsLoadingState
      v-if="loading"
      variant="rows"
      :count="3"
      label="Loading fee structures"
    />
    <p
      v-else-if="loadError"
      class="rounded-md bg-danger/10 p-3 text-body-sm text-danger"
    >
      {{ loadError }}
    </p>

    <div v-else class="space-y-4">
      <p
        v-if="saveNotice"
        class="rounded-md bg-success/10 p-3 text-body-sm text-success"
      >
        {{ saveNotice }}
      </p>

      <VcsCard v-if="structures.length === 0" flush>
        <VcsEmptyState title="No fee structures in this session." />
      </VcsCard>

      <VcsCard v-for="s in structures" :key="s.id" :title="s.name">
        <template #actions>
          <VcsButton
            v-if="canApprove && s.approvalStatus !== 'approved'"
            variant="secondary"
            size="sm"
            :disabled="approvalBusy === s.id"
            @click="approveStructure(s)"
          >
            Approve
          </VcsButton>
          <VcsButton
            v-if="canApprove && s.approvalStatus !== 'rejected'"
            variant="danger"
            size="sm"
            :disabled="approvalBusy === s.id"
            @click="rejectStructure(s)"
          >
            Reject
          </VcsButton>
          <VcsButton
            v-if="canManage"
            variant="ghost"
            size="sm"
            @click="openEdit(s)"
          >
            Edit
          </VcsButton>
        </template>

        <div class="space-y-4">
          <div class="flex flex-wrap items-center gap-2">
            <p class="text-body-sm text-text-secondary">
              {{ className(s.classId) }} · {{ termName(s.termId) }} · {{ s.sessionName }}
            </p>
            <VcsStatusBadge :status="s.approvalStatus" />
            <VcsStatusBadge :status="s.isActive ? 'Active' : 'Inactive'" />
          </div>
          <p
            v-if="s.rejectionReason"
            class="text-body-sm text-danger"
          >
            Rejected: {{ s.rejectionReason }}
          </p>

          <VcsTable>
            <template #caption>Fee items for {{ s.name }}</template>
            <template #header>
              <tr>
                <th scope="col">Item</th>
                <th scope="col" class="text-right">Amount</th>
                <th scope="col" class="text-center">Optional</th>
                <th scope="col">Due</th>
                <th v-if="canManage" scope="col">
                  <span class="sr-only">Actions</span>
                </th>
              </tr>
            </template>

            <tr v-for="item in s.items" :key="item.id">
              <td>
                <div class="font-medium text-text-primary">{{ item.name }}</div>
                <div v-if="headName(item.feeHeadId) && headName(item.feeHeadId) !== item.name" class="text-caption text-text-muted">
                  Bill row: {{ headName(item.feeHeadId) }}
                </div>
                <div v-else-if="!item.feeHeadId" class="text-caption text-warning">Not on a bill row</div>
                <div v-if="item.description" class="text-caption text-text-muted">
                  {{ item.description }}
                </div>
              </td>
              <td class="whitespace-nowrap text-right text-text-primary">
                {{ formatMoney(item.amount) }}
              </td>
              <td class="text-center text-text-secondary">
                {{ item.isOptional ? 'Yes' : 'No' }}
              </td>
              <td class="whitespace-nowrap text-text-secondary">
                {{ item.dueDate ?? '—' }}
              </td>
              <td v-if="canManage">
                <div class="flex flex-wrap justify-end gap-2">
                  <VcsButton
                    variant="ghost"
                    size="sm"
                    @click="openEditItem(s, item)"
                  >
                    Edit
                  </VcsButton>
                  <VcsButton
                    variant="danger"
                    size="sm"
                    @click="removeItem(s, item)"
                  >
                    Delete
                  </VcsButton>
                </div>
              </td>
            </tr>
          </VcsTable>

          <div v-if="canManage">
            <VcsButton variant="ghost" size="sm" @click="openAddItem(s)">
              + Add fee item
            </VcsButton>
          </div>
        </div>
      </VcsCard>
    </div>

    </template>

    <!-- Structure create/edit modal -->
    <VcsModal
      :open="editOpen"
      :title="editingId ? 'Edit fee structure' : 'New fee structure'"
      size="lg"
      @close="editOpen = false"
    >
      <div class="space-y-4">
        <VcsInput
          v-model="form.name"
          label="Name"
          placeholder="e.g. First Term Fees"
        />
        <div class="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <VcsSelect
            v-model="form.classId"
            label="Class (blank = all classes)"
            :options="[
              { value: '', label: 'All classes' },
              ...classes.map((c) => ({ value: c.id, label: c.name })),
            ]"
          />
          <VcsSelect
            v-model="form.termId"
            label="Charged in"
            :options="[
              { value: '', label: 'Every term' },
              ...sessionTerms.map((t) => ({ value: t.id, label: `${t.name} only` })),
            ]"
          />
          <label class="flex items-center gap-2 pt-6 text-body-sm text-text-primary">
            <input
              v-model="form.isActive"
              type="checkbox"
              class="h-4 w-4 accent-brand-primary"
            />
            Active
          </label>
        </div>
        <label class="block space-y-1.5 text-body-sm font-semibold text-text-primary">
          <span>Description</span>
          <textarea
            v-model="form.description"
            rows="2"
            class="block w-full rounded-md border border-border-strong bg-surface px-3.5 py-2 text-body font-normal text-text-primary focus:border-brand-primary focus:outline-none focus:ring-2 focus:ring-brand-primary/25"
          ></textarea>
        </label>

        <fieldset class="rounded-md border border-border-default p-3">
          <legend class="px-1 text-label uppercase text-text-secondary">
            Fee items
          </legend>
          <div class="space-y-3">
            <div
              v-for="(item, idx) in form.items"
              :key="idx"
              class="grid grid-cols-1 gap-2 border-b border-border-default pb-3 last:border-b-0 last:pb-0 sm:grid-cols-12"
            >
              <select
                v-model="item.feeHeadId"
                :aria-label="`Fee item ${idx + 1} bill row`"
                class="w-full rounded-md border border-border-strong bg-surface px-2 py-1.5 text-body-sm text-text-primary focus:border-brand-primary focus:outline-none focus:ring-2 focus:ring-brand-primary/25 sm:col-span-12"
                @change="onHeadChosen(item)"
              >
                <option v-for="o in headOptions" :key="o.value" :value="o.value">{{ o.label }}</option>
              </select>
              <input
                v-model="item.name"
                :aria-label="`Fee item ${idx + 1} name`"
                placeholder="Item name"
                class="w-full rounded-md border border-border-strong bg-surface px-2 py-1.5 text-body-sm text-text-primary placeholder:text-text-muted focus:border-brand-primary focus:outline-none focus:ring-2 focus:ring-brand-primary/25 sm:col-span-3"
              />
              <input
                v-model="item.amount"
                :aria-label="`Fee item ${idx + 1} amount`"
                inputmode="decimal"
                placeholder="Amount"
                class="w-full rounded-md border border-border-strong bg-surface px-2 py-1.5 text-body-sm text-text-primary placeholder:text-text-muted focus:border-brand-primary focus:outline-none focus:ring-2 focus:ring-brand-primary/25 sm:col-span-2"
              />
              <input
                v-model="item.dueDate"
                :aria-label="`Fee item ${idx + 1} due date`"
                type="date"
                class="w-full rounded-md border border-border-strong bg-surface px-2 py-1.5 text-body-sm text-text-primary focus:border-brand-primary focus:outline-none focus:ring-2 focus:ring-brand-primary/25 sm:col-span-3"
              />
              <label
                class="flex items-center gap-2 text-body-sm text-text-secondary sm:col-span-2"
              >
                <input
                  v-model="item.isOptional"
                  type="checkbox"
                  class="h-4 w-4 accent-brand-primary"
                />
                Optional
              </label>
              <VcsButton
                type="button"
                variant="danger"
                size="sm"
                class="justify-self-start sm:col-span-2 sm:justify-self-end"
                @click="removeItemRow(idx)"
              >
                Remove
              </VcsButton>
            </div>
            <VcsButton
              type="button"
              variant="secondary"
              size="sm"
              @click="addItemRow"
            >
              + Add item
            </VcsButton>
          </div>
        </fieldset>

        <p
          v-if="formError"
          class="rounded-md bg-danger/10 p-2 text-body-sm text-danger"
        >
          {{ formError }}
        </p>
      </div>
      <template #footer>
        <VcsButton variant="secondary" @click="editOpen = false">
          Cancel
        </VcsButton>
        <VcsButton :disabled="saving" :loading="saving" @click="submitForm">
          {{ saving ? 'Saving…' : 'Save' }}
        </VcsButton>
      </template>
    </VcsModal>

    <!-- Single fee-item modal -->
    <VcsModal
      :open="itemModalOpen"
      :title="itemEditingId ? 'Edit fee item' : 'Add fee item'"
      @close="itemModalOpen = false"
    >
      <div class="space-y-3">
        <VcsSelect
          v-model="itemForm.feeHeadId"
          label="Bill row"
          :options="headOptions"
          @update:model-value="() => { const h = feeHeads.find((x) => x.id === itemForm.feeHeadId); if (h && !itemForm.name.trim()) itemForm.name = h.name }"
        />
        <VcsInput v-model="itemForm.name" label="Name" />
        <VcsInput
          v-model="itemForm.amount"
          label="Amount"
          inputmode="decimal"
        />
        <VcsInput
          v-model="itemForm.dueDate"
          label="Due date"
          type="date"
        />
        <label class="flex items-center gap-2 text-body-sm text-text-primary">
          <input
            v-model="itemForm.isOptional"
            type="checkbox"
            class="h-4 w-4 accent-brand-primary"
          />
          Optional fee
        </label>
        <label class="block space-y-1.5 text-body-sm font-semibold text-text-primary">
          <span>Description</span>
          <textarea
            v-model="itemForm.description"
            rows="2"
            class="block w-full rounded-md border border-border-strong bg-surface px-3.5 py-2 text-body font-normal text-text-primary focus:border-brand-primary focus:outline-none focus:ring-2 focus:ring-brand-primary/25"
          ></textarea>
        </label>
      </div>
      <template #footer>
        <VcsButton variant="secondary" @click="itemModalOpen = false">
          Cancel
        </VcsButton>
        <VcsButton
          :disabled="itemSaving"
          :loading="itemSaving"
          @click="submitItem"
        >
          {{ itemSaving ? 'Saving…' : 'Save' }}
        </VcsButton>
      </template>
    </VcsModal>
  </div>
</template>
