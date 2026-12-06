<script setup lang="ts">
import { useAuthStore } from '~/stores/auth'
import { peopleApi } from '~/services/people'
import { usePaginated } from '~/composables/usePaginated'
import { formatApiError } from '~/utils/errors'
import type { StaffProfile } from '~/shared/types'

definePageMeta({ layout: 'staff', permissions: ['staff.view'] })

const genderOptions = [
  { label: '—', value: '' },
  { label: 'Male', value: 'male' },
  { label: 'Female', value: 'female' },
  { label: 'Other', value: 'other' },
]

const auth = useAuthStore()
const canCreate = computed(() => auth.can('staff.create'))
const canUpdate = computed(() => auth.can('staff.update'))
const canDelete = computed(() => auth.can('staff.delete'))

const { items, total, loading, error, load } = usePaginated<StaffProfile>(peopleApi.listStaff)
const includeInactive = ref(false)

const modalOpen = ref(false)
const editing = ref<StaffProfile | null>(null)
const saving = ref(false)
const formError = ref<string | null>(null)
const form = reactive({
  staffNumber: '',
  firstName: '',
  lastName: '',
  otherNames: '',
  jobTitle: '',
  department: '',
  email: '',
  phone: '',
  gender: '',
  hiredAt: '',
})

async function refresh() {
  await load({ perPage: 100, ...(includeInactive.value ? {} : { isActive: true }) })
}

function openCreate() {
  editing.value = null
  formError.value = null
  Object.assign(form, { staffNumber: '', firstName: '', lastName: '', otherNames: '', jobTitle: '', department: '', email: '', phone: '', gender: '', hiredAt: '' })
  modalOpen.value = true
}

function openEdit(staff: StaffProfile) {
  editing.value = staff
  formError.value = null
  Object.assign(form, {
    staffNumber: staff.staffNumber,
    firstName: staff.firstName,
    lastName: staff.lastName,
    otherNames: staff.otherNames ?? '',
    jobTitle: staff.jobTitle ?? '',
    department: staff.department ?? '',
    email: staff.email ?? '',
    phone: staff.phone ?? '',
    gender: staff.gender ?? '',
    hiredAt: staff.hiredAt ?? '',
  })
  modalOpen.value = true
}

async function submit() {
  saving.value = true
  formError.value = null
  try {
    const body = {
      staffNumber: form.staffNumber,
      firstName: form.firstName,
      lastName: form.lastName,
      ...(form.otherNames ? { otherNames: form.otherNames } : {}),
      ...(form.jobTitle ? { jobTitle: form.jobTitle } : {}),
      ...(form.department ? { department: form.department } : {}),
      ...(form.email ? { email: form.email } : {}),
      ...(form.phone ? { phone: form.phone } : {}),
      ...(form.gender ? { gender: form.gender as 'male' | 'female' | 'other' } : {}),
      ...(form.hiredAt ? { hiredAt: form.hiredAt } : {}),
    }
    if (editing.value) {
      await peopleApi.updateStaff(editing.value.id, body)
    } else {
      await peopleApi.createStaff(body)
    }
    modalOpen.value = false
    await refresh()
  } catch (e) {
    formError.value = formatApiError(e)
  } finally {
    saving.value = false
  }
}

async function deactivate(staff: StaffProfile) {
  if (!confirm(`Deactivate ${staff.firstName} ${staff.lastName}?`)) {
    return
  }
  try {
    await peopleApi.deactivateStaff(staff.id)
    await refresh()
  } catch (e) {
    error.value = formatApiError(e)
  }
}

onMounted(refresh)
</script>

<template>
  <div class="space-y-6">
    <VcsPageHeader title="Staff (non-teaching)" :description="`${total} non-teaching staff record(s).`">
      <template v-if="canCreate" #actions>
        <VcsButton @click="openCreate">New staff</VcsButton>
      </template>
    </VcsPageHeader>

    <div class="flex justify-end">
      <label class="inline-flex items-center gap-2 text-body-sm text-text-secondary">
        <input
          v-model="includeInactive"
          type="checkbox"
          class="h-4 w-4 accent-brand-primary"
          @change="refresh"
        >
        Show inactive
      </label>
    </div>

    <div
      v-if="error"
      class="flex flex-wrap items-center justify-between gap-3 rounded-md bg-danger/10 p-4 text-body-sm text-danger"
    >
      <span>{{ error }}</span>
      <VcsButton size="sm" variant="ghost" @click="refresh">Retry</VcsButton>
    </div>

    <VcsCard v-if="loading" flush>
      <div class="p-6">
        <VcsLoadingState variant="rows" :count="4" label="Loading staff" />
      </div>
    </VcsCard>
    <VcsCard v-else-if="items.length === 0" flush>
      <VcsEmptyState title="No staff" description="No non-teaching staff records were found." />
    </VcsCard>
    <VcsTable v-else>
      <template #caption>Non-teaching staff</template>
      <template #header>
        <tr>
          <th scope="col">Staff no.</th>
          <th scope="col">Name</th>
          <th scope="col">Role / dept</th>
          <th scope="col">Contact</th>
          <th v-if="canUpdate || canDelete" scope="col" class="text-right">Actions</th>
        </tr>
      </template>
      <tr v-for="staff in items" :key="staff.id">
        <td class="text-text-secondary">{{ staff.staffNumber }}</td>
        <td class="font-medium text-text-primary">{{ staff.firstName }} {{ staff.lastName }}</td>
        <td class="text-text-secondary">
          {{ staff.jobTitle || '—' }}<span v-if="staff.department"> · {{ staff.department }}</span>
        </td>
        <td class="text-text-secondary">{{ staff.email || '—' }}</td>
        <td v-if="canUpdate || canDelete" class="text-right">
          <div class="flex flex-wrap justify-end gap-2">
            <VcsButton v-if="canUpdate" size="sm" variant="ghost" @click="openEdit(staff)">
              Edit
            </VcsButton>
            <VcsButton
              v-if="canDelete && staff.isActive"
              size="sm"
              variant="danger"
              @click="deactivate(staff)"
            >
              Deactivate
            </VcsButton>
          </div>
        </td>
      </tr>
    </VcsTable>

    <VcsModal
      :open="modalOpen"
      :title="editing ? 'Edit staff' : 'New staff'"
      size="lg"
      @close="modalOpen = false"
    >
      <form class="space-y-4" @submit.prevent="submit">
        <p v-if="formError" class="rounded-md bg-danger/10 p-3 text-body-sm text-danger">
          {{ formError }}
        </p>
        <div class="grid gap-4 sm:grid-cols-3">
          <VcsInput v-model="form.staffNumber" label="Staff number" required :maxlength="50" />
          <VcsInput v-model="form.firstName" label="First name" required :maxlength="150" />
          <VcsInput v-model="form.lastName" label="Last name" required :maxlength="150" />
        </div>
        <div class="grid gap-4 sm:grid-cols-2">
          <VcsInput v-model="form.jobTitle" label="Job title" :maxlength="150" />
          <VcsInput v-model="form.department" label="Department" :maxlength="150" />
        </div>
        <div class="grid gap-4 sm:grid-cols-3">
          <VcsInput v-model="form.email" label="Email" type="email" :maxlength="255" />
          <VcsInput v-model="form.phone" label="Phone" :maxlength="50" />
          <VcsSelect v-model="form.gender" label="Gender" :options="genderOptions" />
        </div>
        <VcsInput v-model="form.hiredAt" label="Hired at" type="date" />
      </form>
      <template #footer>
        <VcsButton variant="secondary" @click="modalOpen = false">Cancel</VcsButton>
        <VcsButton :loading="saving" @click="submit">
          {{ saving ? 'Saving…' : 'Save' }}
        </VcsButton>
      </template>
    </VcsModal>
  </div>
</template>
