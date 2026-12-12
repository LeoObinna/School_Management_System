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
import type {
  AcademicSession,
  Student,
  StudentDiscountType,
  StudentDiscountWithStudent,
} from '~/shared/types'

definePageMeta({ layout: 'staff', permissions: ['fees.discounts.manage'] })

const auth = useAuthStore()
const canManage = computed(() => auth.can('fees.discounts.manage'))

const DISCOUNT_TYPES: { value: StudentDiscountType; label: string }[] = [
  { value: 'scholarship', label: 'Scholarship' },
  { value: 'sibling', label: 'Sibling' },
  { value: 'staff', label: 'Staff' },
  { value: 'other', label: 'Other' },
]

const loading = ref(false)
const loadError = ref<string | null>(null)
const saveNotice = ref<string | null>(null)
const discounts = ref<StudentDiscountWithStudent[]>([])
const sessions = ref<AcademicSession[]>([])
const students = ref<Student[]>([])
const sessionFilter = ref('')

async function loadBase() {
  const [sessPage, studentPage] = await Promise.all([
    academicsApi.listSessions({ perPage: 100 }),
    peopleApi.listStudents({ perPage: 200 }),
  ])
  sessions.value = sessPage.data
  students.value = studentPage.data
  sessionFilter.value =
    sessions.value.find((s) => s.isCurrent)?.id ?? sessions.value[0]?.id ?? ''
}

async function loadDiscounts() {
  loading.value = true
  loadError.value = null
  try {
    const res = await financeApi.listDiscounts({
      sessionId: sessionFilter.value || undefined,
      perPage: 200,
    })
    discounts.value = res.data
  } catch (e) {
    loadError.value = formatApiError(e)
  } finally {
    loading.value = false
  }
}

watch(sessionFilter, loadDiscounts)
onMounted(async () => {
  try {
    await loadBase()
    await loadDiscounts()
  } catch (e) {
    loadError.value = formatApiError(e)
  }
})

function studentName(id: string) {
  const s = students.value.find((x) => x.id === id)
  if (!s) return '—'
  return `${s.firstName} ${s.lastName}`.trim()
}

function discountValue(d: StudentDiscountWithStudent): string {
  if (d.amountKobo != null) return formatMoney(d.amountKobo)
  if (d.percentBasisPoints != null) {
    return `${(d.percentBasisPoints / 100).toFixed(2).replace(/\.?0+$/, '')}%`
  }
  return '—'
}

// --- Create / edit ----------------------------------------------------------
const editOpen = ref(false)
const saving = ref(false)
const formError = ref<string | null>(null)
const editingId = ref<string | null>(null)

const form = reactive({
  studentId: '',
  sessionId: '',
  type: 'scholarship' as StudentDiscountType,
  name: '',
  mode: 'amount' as 'amount' | 'percent',
  amount: '',
  percent: '',
  reason: '',
  isActive: true,
})

function resetForm() {
  Object.assign(form, {
    studentId: '',
    sessionId: sessionFilter.value,
    type: 'scholarship',
    name: '',
    mode: 'amount',
    amount: '',
    percent: '',
    reason: '',
    isActive: true,
  })
}

function openCreate() {
  editingId.value = null
  saveNotice.value = null
  formError.value = null
  resetForm()
  editOpen.value = true
}

function openEdit(d: StudentDiscountWithStudent) {
  editingId.value = d.id
  saveNotice.value = null
  formError.value = null
  Object.assign(form, {
    studentId: d.studentId,
    sessionId: d.sessionId,
    type: d.type,
    name: d.name,
    mode: d.amountKobo != null ? 'amount' : 'percent',
    amount: d.amountKobo != null ? koboToNaira(d.amountKobo) : '',
    percent:
      d.percentBasisPoints != null
        ? String(d.percentBasisPoints / 100)
        : '',
    reason: d.reason ?? '',
    isActive: d.isActive,
  })
  editOpen.value = true
}

async function save() {
  formError.value = null
  if (!form.studentId) {
    formError.value = 'Select a student.'
    return
  }
  if (!form.sessionId) {
    formError.value = 'Select a session.'
    return
  }
  if (!form.name.trim()) {
    formError.value = 'Enter a discount name.'
    return
  }
  let amountKobo: number | undefined
  let percentBasisPoints: number | undefined
  if (form.mode === 'amount') {
    try {
      amountKobo = parseNairaToKobo(form.amount)
    } catch {
      formError.value = 'Enter a valid amount.'
      return
    }
    if (amountKobo <= 0) {
      formError.value = 'Amount must be positive.'
      return
    }
  } else {
    const pct = Number(form.percent)
    if (!Number.isFinite(pct) || pct <= 0 || pct > 100) {
      formError.value = 'Enter a percentage between 0 and 100.'
      return
    }
    percentBasisPoints = Math.round(pct * 100)
  }
  saving.value = true
  try {
    if (editingId.value) {
      await financeApi.updateDiscount(editingId.value, {
        name: form.name.trim(),
        amountKobo: form.mode === 'amount' ? amountKobo ?? null : undefined,
        percentBasisPoints:
          form.mode === 'percent' ? percentBasisPoints ?? null : undefined,
        isActive: form.isActive,
        reason: form.reason.trim(),
      })
      saveNotice.value = 'Discount updated.'
    } else {
      await financeApi.createDiscount({
        studentId: form.studentId,
        sessionId: form.sessionId,
        type: form.type,
        name: form.name.trim(),
        amountKobo: form.mode === 'amount' ? amountKobo ?? null : null,
        percentBasisPoints:
          form.mode === 'percent' ? percentBasisPoints ?? null : null,
        isActive: form.isActive,
        reason: form.reason.trim(),
      })
      saveNotice.value = 'Discount awarded.'
    }
    editOpen.value = false
    await loadDiscounts()
  } catch (e) {
    formError.value = formatApiError(e)
  } finally {
    saving.value = false
  }
}

async function remove(d: StudentDiscountWithStudent) {
  if (!confirm(`Delete discount "${d.name}"?`)) return
  try {
    await financeApi.deleteDiscount(d.id)
    saveNotice.value = 'Discount deleted.'
    await loadDiscounts()
  } catch (e) {
    loadError.value = formatApiError(e)
  }
}
</script>

<template>
  <div class="space-y-6">
    <VcsPageHeader
      title="Discounts & scholarships"
      description="Award scholarships and other fee reductions. Active grants for a session are applied automatically when invoices are generated; sibling discounts are derived from enrolment and school settings."
    >
      <template #actions>
        <VcsButton v-if="canManage" @click="openCreate">New discount</VcsButton>
      </template>
    </VcsPageHeader>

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
      label="Loading discounts"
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

      <VcsCard v-if="discounts.length === 0" flush>
        <VcsEmptyState title="No discounts awarded in this session." />
      </VcsCard>

      <VcsCard v-else flush>
        <VcsTable>
          <template #header>
            <tr>
              <th scope="col">Student</th>
              <th scope="col">Type</th>
              <th scope="col">Name</th>
              <th scope="col" class="text-right">Value</th>
              <th scope="col">Status</th>
              <th v-if="canManage" scope="col">
                <span class="sr-only">Actions</span>
              </th>
            </tr>
          </template>
          <tr v-for="d in discounts" :key="d.id">
            <td>
              <div class="font-medium text-text-primary">
                {{ d.studentName }}
              </div>
              <div class="text-body-sm text-text-secondary">
                {{ d.admissionNumber ?? '—' }} · {{ d.sessionName }}
              </div>
            </td>
            <td class="capitalize">{{ d.type }}</td>
            <td>{{ d.name }}</td>
            <td class="text-right font-medium">{{ discountValue(d) }}</td>
            <td>
              <VcsStatusBadge :status="d.isActive ? 'Active' : 'Inactive'" />
            </td>
            <td v-if="canManage" class="text-right">
              <div class="flex justify-end gap-2">
                <VcsButton variant="ghost" size="sm" @click="openEdit(d)">
                  Edit
                </VcsButton>
                <VcsButton variant="danger" size="sm" @click="remove(d)">
                  Delete
                </VcsButton>
              </div>
            </td>
          </tr>
        </VcsTable>
      </VcsCard>
    </div>

    <VcsModal
      :open="editOpen"
      :title="editingId ? 'Edit discount' : 'New discount'"
      size="lg"
      @close="editOpen = false"
    >
      <div class="space-y-4">
        <p v-if="formError" class="rounded-md bg-danger/10 p-3 text-body-sm text-danger">
          {{ formError }}
        </p>
        <div class="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <VcsSelect
            v-model="form.sessionId"
            label="Session"
            required
            :options="sessions.map((s) => ({ value: s.id, label: s.name }))"
          />
          <VcsSelect
            v-model="form.type"
            label="Type"
            :options="DISCOUNT_TYPES"
          />
        </div>
        <VcsSelect
          v-model="form.studentId"
          label="Student"
          required
          placeholder="Select a student"
          :options="students.map((s) => ({
            value: s.id,
            label: `${s.firstName} ${s.lastName}${s.admissionNumber ? ` (${s.admissionNumber})` : ''}`,
          }))"
        />
        <VcsInput v-model="form.name" label="Name" required placeholder="e.g. Principal's scholarship" />
        <div class="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <VcsSelect
            v-model="form.mode"
            label="Discount basis"
            :options="[
              { value: 'amount', label: 'Fixed amount' },
              { value: 'percent', label: 'Percentage of subtotal' },
            ]"
          />
          <VcsInput
            v-if="form.mode === 'amount'"
            v-model="form.amount"
            label="Amount (₦)"
            inputmode="decimal"
            placeholder="50000.00"
          />
          <VcsInput
            v-else
            v-model="form.percent"
            label="Percentage (%)"
            inputmode="decimal"
            placeholder="10"
          />
        </div>
        <VcsInput v-model="form.reason" label="Reason / notes" placeholder="Optional" />
        <label class="flex items-center gap-2 text-body-sm text-text-primary">
          <input v-model="form.isActive" type="checkbox" class="h-4 w-4" />
          Active (applied to new invoices in this session)
        </label>
      </div>
      <template #footer>
        <VcsButton variant="ghost" @click="editOpen = false">Cancel</VcsButton>
        <VcsButton :loading="saving" @click="save">
          {{ editingId ? 'Save changes' : 'Award discount' }}
        </VcsButton>
      </template>
    </VcsModal>
  </div>
</template>
