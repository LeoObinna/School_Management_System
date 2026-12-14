<script setup lang="ts">
/**
 * HR contracts (Phase 6).
 *
 * HR drafts and submits a contract; a separate approver decides it. The
 * list exposes the payroll-facing status, and only an active contract
 * can be terminated.
 */
import { contractsApi } from '~/services/contracts'
import { peopleApi } from '~/services/people'
import { useAuthStore } from '~/stores/auth'
import { formatApiError } from '~/utils/errors'
import type { StaffContractItem } from '~/shared/types'
import type {
  StaffContractType,
  StaffContractStatus,
} from '~/shared/schemas'

definePageMeta({
  layout: 'staff',
  permissions: ['staff.contracts.view'],
})

const auth = useAuthStore()
const canManage = computed(() => auth.can('staff.contracts.manage'))
const canApprove = computed(() => auth.can('staff.contracts.approve'))

const loading = ref(false)
const error = ref<string | null>(null)
const notice = ref<string | null>(null)
const rows = ref<StaffContractItem[]>([])
const teachers = ref<Array<{ id: string; name: string }>>([])
const staff = ref<Array<{ id: string; name: string }>>([])

const CONTRACT_TYPES: Array<{ label: string; value: StaffContractType }> = [
  { label: 'Permanent', value: 'permanent' },
  { label: 'Fixed term', value: 'fixed_term' },
  { label: 'Part time', value: 'part_time' },
  { label: 'Probation', value: 'probation' },
  { label: 'Internship', value: 'internship' },
  { label: 'Volunteer', value: 'volunteer' },
]

const STATUS_FILTERS: Array<{ label: string; value: string }> = [
  { label: 'All statuses', value: '' },
  { label: 'Draft', value: 'draft' },
  { label: 'Pending approval', value: 'pending_approval' },
  { label: 'Active', value: 'active' },
  { label: 'Rejected', value: 'rejected' },
  { label: 'Terminated', value: 'terminated' },
  { label: 'Expired', value: 'expired' },
]

const statusFilter = ref('')
const form = reactive({
  personType: 'teacher' as 'teacher' | 'staff',
  personId: '',
  contractNumber: '',
  contractType: 'permanent' as StaffContractType,
  jobTitle: '',
  department: '',
  startDate: '',
  endDate: '',
  salaryAmount: '',
  currency: 'NGN',
  terms: '',
})
const submitting = ref(false)

const personOptions = computed(() =>
  (form.personType === 'teacher' ? teachers.value : staff.value).map((p) => ({
    label: p.name,
    value: p.id,
  })),
)

async function loadPeople() {
  try {
    const [teacherPage, staffPage] = await Promise.all([
      peopleApi.listTeachers({ perPage: 100 }),
      peopleApi.listStaff({ perPage: 100 }),
    ])
    teachers.value = teacherPage.data.map((t) => ({
      id: t.id,
      name: `${t.firstName} ${t.lastName}`.trim(),
    }))
    staff.value = staffPage.data.map((s) => ({
      id: s.id,
      name: `${s.firstName} ${s.lastName}`.trim(),
    }))
  } catch {
    // The list is still usable; the server validates the chosen person.
  }
}

async function load() {
  loading.value = true
  error.value = null
  try {
    const result = await contractsApi.list({
      perPage: 100,
      status: (statusFilter.value || undefined) as StaffContractStatus | undefined,
    })
    rows.value = result.data
  } catch (e) {
    error.value = formatApiError(e)
  } finally {
    loading.value = false
  }
}

onMounted(async () => {
  await Promise.all([loadPeople(), load()])
})

async function createContract() {
  error.value = null
  notice.value = null
  if (!form.personId || !form.contractNumber.trim() || !form.jobTitle.trim()) {
    error.value = 'Person, contract number and job title are required.'
    return
  }
  if (!form.startDate) {
    error.value = 'Start date is required.'
    return
  }
  submitting.value = true
  try {
    await contractsApi.create({
      personType: form.personType,
      teacherId: form.personType === 'teacher' ? form.personId : undefined,
      staffProfileId: form.personType === 'staff' ? form.personId : undefined,
      contractNumber: form.contractNumber.trim(),
      contractType: form.contractType,
      jobTitle: form.jobTitle.trim(),
      department: form.department.trim() || undefined,
      startDate: form.startDate,
      endDate: form.endDate || undefined,
      salaryAmount: Math.round(Number(form.salaryAmount || '0') * 100),
      currency: form.currency.trim().toUpperCase(),
      terms: form.terms.trim() || undefined,
    })
    form.contractNumber = ''
    form.jobTitle = ''
    form.department = ''
    form.startDate = ''
    form.endDate = ''
    form.salaryAmount = ''
    form.terms = ''
    notice.value = 'Contract drafted.'
    await load()
  } catch (e) {
    error.value = formatApiError(e)
  } finally {
    submitting.value = false
  }
}

async function submitForApproval(row: StaffContractItem) {
  await act(() => contractsApi.submit(row.id), 'Contract submitted for approval.')
}

async function approve(row: StaffContractItem) {
  await act(
    () => contractsApi.decide(row.id, { decision: 'approved' }),
    'Contract approved.',
  )
}

async function reject(row: StaffContractItem) {
  const reason = window.prompt('Reason for rejecting this contract:')
  if (!reason?.trim()) return
  await act(
    () => contractsApi.decide(row.id, { decision: 'rejected', reason }),
    'Contract rejected.',
  )
}

async function terminate(row: StaffContractItem) {
  const reason = window.prompt('Reason for terminating this contract:')
  if (!reason?.trim()) return
  await act(
    () => contractsApi.terminate(row.id, { reason }),
    'Contract terminated.',
  )
}

async function act(action: () => Promise<unknown>, message: string) {
  error.value = null
  notice.value = null
  try {
    await action()
    notice.value = message
    await load()
  } catch (e) {
    error.value = formatApiError(e)
  }
}

function formatDate(value: string | null): string {
  return value ?? '—'
}

function formatSalary(row: StaffContractItem): string {
  return `${row.currency} ${(row.salaryAmount / 100).toLocaleString(undefined, {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`
}
</script>

<template>
  <div class="space-y-6">
    <VcsPageHeader
      title="HR contracts"
      description="Draft employment contracts, submit them for approval and record termination. Only an active contract is a payroll input."
    />

    <p v-if="error" class="rounded-md bg-danger/10 p-3 text-body-sm text-danger">
      {{ error }}
    </p>
    <p v-if="notice" class="rounded-md bg-success/10 p-3 text-body-sm text-success">
      {{ notice }}
    </p>

    <VcsCard v-if="canManage">
      <h2 class="text-body font-semibold text-text-primary">New contract</h2>
      <div class="mt-3 grid grid-cols-1 gap-4 sm:grid-cols-2">
        <VcsSelect
          v-model="form.personType"
          label="Person type"
          :options="[
            { label: 'Teacher', value: 'teacher' },
            { label: 'Non-teaching staff', value: 'staff' },
          ]"
        />
        <VcsSelect
          v-model="form.personId"
          label="Person"
          :options="personOptions"
          placeholder="Select a person"
        />
        <VcsInput v-model="form.contractNumber" label="Contract number" />
        <VcsSelect
          v-model="form.contractType"
          label="Contract type"
          :options="CONTRACT_TYPES"
        />
        <VcsInput v-model="form.jobTitle" label="Job title" />
        <VcsInput v-model="form.department" label="Department" />
        <VcsInput v-model="form.startDate" label="Start date" type="date" />
        <VcsInput v-model="form.endDate" label="End date" type="date" />
        <VcsInput
          v-model="form.salaryAmount"
          label="Gross salary (major units)"
          type="number"
        />
        <VcsInput v-model="form.currency" label="Currency" />
      </div>
      <VcsInput
        v-model="form.terms"
        label="Terms / notes"
        class="mt-4"
      />
      <div class="mt-4">
        <VcsButton :loading="submitting" @click="createContract">
          Save draft
        </VcsButton>
      </div>
    </VcsCard>

    <VcsCard>
      <div class="flex flex-wrap items-center justify-between gap-3">
        <h2 class="text-body font-semibold text-text-primary">Contracts</h2>
        <div class="w-56">
          <VcsSelect
            v-model="statusFilter"
            label="Filter"
            :options="STATUS_FILTERS"
            @update:model-value="load"
          />
        </div>
      </div>

      <p v-if="loading" class="mt-4 text-body-sm text-text-muted">Loading…</p>
      <p v-else-if="rows.length === 0" class="mt-4 text-body-sm text-text-muted">
        No contracts match this filter.
      </p>

      <VcsTable v-else class="mt-4">
        <template #header>
          <tr>
            <th>Person</th>
            <th>Contract</th>
            <th>Type</th>
            <th>Period</th>
            <th>Salary</th>
            <th>Status</th>
            <th>Actions</th>
          </tr>
        </template>
        <tr v-for="row in rows" :key="row.id">
          <td>
            <p class="font-medium">{{ row.personName }}</p>
            <p class="text-caption text-text-muted">{{ row.staffNumber ?? '—' }}</p>
          </td>
          <td>
            <p class="font-medium">{{ row.contractNumber }}</p>
            <p class="text-caption text-text-muted">{{ row.jobTitle }}</p>
          </td>
          <td class="capitalize">{{ row.contractType.replace('_', ' ') }}</td>
          <td>
            {{ formatDate(row.startDate) }}
            <span class="text-text-muted">→</span>
            {{ formatDate(row.endDate) }}
          </td>
          <td>{{ formatSalary(row) }}</td>
          <td><VcsStatusBadge :status="row.status" /></td>
          <td>
            <div class="flex flex-wrap gap-2">
              <VcsButton
                v-if="canManage && (row.status === 'draft' || row.status === 'rejected')"
                size="sm"
                variant="secondary"
                @click="submitForApproval(row)"
              >
                Submit
              </VcsButton>
              <template v-if="canApprove && row.status === 'pending_approval'">
                <VcsButton size="sm" @click="approve(row)">Approve</VcsButton>
                <VcsButton size="sm" variant="danger" @click="reject(row)">
                  Reject
                </VcsButton>
              </template>
              <VcsButton
                v-if="canManage && (row.status === 'active' || row.status === 'expired')"
                size="sm"
                variant="danger"
                @click="terminate(row)"
              >
                Terminate
              </VcsButton>
            </div>
          </td>
        </tr>
      </VcsTable>
    </VcsCard>
  </div>
</template>
