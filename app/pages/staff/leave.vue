<script setup lang="ts">
import { staffLeaveApi } from '~/services/staff-leave'
import { useAuthStore } from '~/stores/auth'
import { formatApiError } from '~/utils/errors'
import type { StaffLeaveRequestItem } from '~/shared/types'
import type { StaffLeaveType } from '~/shared/schemas'

definePageMeta({ layout: 'staff', permissions: ['staff.leave.request'] })

const auth = useAuthStore()
const canManage = computed(() => auth.can('staff.leave.manage'))

const loading = ref(false)
const error = ref<string | null>(null)
const notice = ref<string | null>(null)
const rows = ref<StaffLeaveRequestItem[]>([])

const form = reactive({
  leaveType: 'annual' as StaffLeaveType,
  startDate: '',
  endDate: '',
  reason: '',
  teacherId: '',
})
const submitting = ref(false)

const LEAVE_TYPES: Array<{ label: string; value: StaffLeaveType }> = [
  { label: 'Annual', value: 'annual' },
  { label: 'Sick', value: 'sick' },
  { label: 'Maternity', value: 'maternity' },
  { label: 'Compassionate', value: 'compassionate' },
  { label: 'Unpaid', value: 'unpaid' },
  { label: 'Other', value: 'other' },
]

async function load() {
  loading.value = true
  error.value = null
  try {
    const result = await staffLeaveApi.list({ perPage: 50 })
    rows.value = result.data
  } catch (e) {
    error.value = formatApiError(e)
  } finally {
    loading.value = false
  }
}

onMounted(load)

async function submit() {
  error.value = null
  notice.value = null
  if (!form.startDate || !form.endDate || !form.reason.trim()) {
    error.value = 'Start date, end date and reason are required.'
    return
  }
  submitting.value = true
  try {
    await staffLeaveApi.create({
      leaveType: form.leaveType,
      startDate: form.startDate,
      endDate: form.endDate,
      reason: form.reason.trim(),
      teacherId: canManage.value && form.teacherId ? form.teacherId : undefined,
    })
    form.startDate = ''
    form.endDate = ''
    form.reason = ''
    notice.value = 'Leave request submitted.'
    await load()
  } catch (e) {
    error.value = formatApiError(e)
  } finally {
    submitting.value = false
  }
}

async function decide(
  row: StaffLeaveRequestItem,
  status: 'approved' | 'rejected' | 'cancelled',
) {
  error.value = null
  notice.value = null
  try {
    await staffLeaveApi.decide(row.id, { status })
    notice.value = `Request ${status}.`
    await load()
  } catch (e) {
    error.value = formatApiError(e)
  }
}

function statusTone(status: string): string {
  if (status === 'approved') return 'text-success'
  if (status === 'rejected') return 'text-danger'
  if (status === 'cancelled') return 'text-text-muted'
  return 'text-warning'
}
</script>

<template>
  <div class="space-y-6">
    <VcsPageHeader
      title="Staff leave"
      description="Request leave and track approval. Approved leave feeds gate-hours reconciliation."
    />

    <p v-if="error" class="rounded-md bg-danger/10 p-3 text-body-sm text-danger">
      {{ error }}
    </p>
    <p v-if="notice" class="rounded-md bg-success/10 p-3 text-body-sm text-success">
      {{ notice }}
    </p>

    <VcsCard>
      <h2 class="text-body font-semibold text-text-primary">New request</h2>
      <div class="mt-3 grid grid-cols-1 gap-4 sm:grid-cols-2">
        <VcsSelect v-model="form.leaveType" label="Type" :options="LEAVE_TYPES" />
        <VcsInput v-model="form.startDate" label="Start date" type="date" />
        <VcsInput v-model="form.endDate" label="End date" type="date" />
        <VcsInput
          v-if="canManage"
          v-model="form.teacherId"
          label="Teacher ID (optional)"
          placeholder="File on behalf of a teacher"
        />
      </div>
      <VcsInput
        v-model="form.reason"
        label="Reason"
        class="mt-4"
        :maxlength="2000"
      />
      <div class="mt-4">
        <VcsButton :disabled="submitting" @click="submit">
          {{ submitting ? 'Submitting…' : 'Submit request' }}
        </VcsButton>
      </div>
    </VcsCard>

    <VcsLoadingState v-if="loading && rows.length === 0" />

    <VcsCard v-else>
      <VcsTable>
        <thead>
          <tr>
            <th>Person</th>
            <th>Type</th>
            <th>Dates</th>
            <th>Days</th>
            <th>Status</th>
            <th>Actions</th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="row in rows" :key="row.id">
            <td>{{ row.personName }}</td>
            <td class="capitalize">{{ row.leaveType }}</td>
            <td>{{ row.startDate }} → {{ row.endDate }}</td>
            <td>{{ row.days }}</td>
            <td>
              <span :class="statusTone(row.status)" class="font-medium capitalize">
                {{ row.status }}
              </span>
            </td>
            <td class="space-x-2 whitespace-nowrap">
              <template v-if="canManage && row.status === 'pending'">
                <VcsButton size="sm" @click="decide(row, 'approved')">
                  Approve
                </VcsButton>
                <VcsButton
                  variant="secondary"
                  size="sm"
                  @click="decide(row, 'rejected')"
                >
                  Reject
                </VcsButton>
              </template>
              <VcsButton
                v-if="row.status === 'pending'"
                variant="ghost"
                size="sm"
                @click="decide(row, 'cancelled')"
              >
                Cancel
              </VcsButton>
            </td>
          </tr>
        </tbody>
      </VcsTable>
      <VcsEmptyState
        v-if="rows.length === 0"
        title="No leave requests"
        description="Requests you file will appear here."
      />
    </VcsCard>
  </div>
</template>
