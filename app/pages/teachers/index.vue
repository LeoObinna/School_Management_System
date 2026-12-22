<script setup lang="ts">
import { accountContact } from '~/utils/contact'
import { useAuthStore } from '~/stores/auth'
import { peopleApi } from '~/services/people'
import { usersApi } from '~/services/users'
import { usePaginated } from '~/composables/usePaginated'
import { formatApiError } from '~/utils/errors'
import type { Teacher, UserListItem } from '~/shared/types'

definePageMeta({ layout: 'staff', permissions: ['teachers.view'] })

const genderOptions = [
  { label: '—', value: '' },
  { label: 'Male', value: 'male' },
  { label: 'Female', value: 'female' },
  { label: 'Other', value: 'other' },
]

const auth = useAuthStore()
const canCreate = computed(() => auth.can('teachers.create'))
const canUpdate = computed(() => auth.can('teachers.update'))
const canDelete = computed(() => auth.can('teachers.delete'))
const canLinkAccount = computed(() => auth.can('users.view'))

/** Teachers need a linked login account for the teacher portal. */
const accountOptions = ref<Array<{ label: string; value: string }>>([
  { label: '— Not linked —', value: '' },
])

async function loadAccountOptions() {
  if (!canLinkAccount.value || accountOptions.value.length > 1) return
  try {
    const res = await usersApi.listUsers({ perPage: 100, isActive: true })
    accountOptions.value = [
      { label: '— Not linked —', value: '' },
      ...res.data.map((user: UserListItem) => ({
        label: `${user.name} <${accountContact(user)}>`,
        value: user.id,
      })),
    ]
  } catch {
    // Optional picker; the record form still works without it.
  }
}

const { items, total, loading, error, load } = usePaginated<Teacher>(peopleApi.listTeachers)
const includeInactive = ref(false)

const modalOpen = ref(false)
const editing = ref<Teacher | null>(null)
const saving = ref(false)
const formError = ref<string | null>(null)
const form = reactive({
  staffNumber: '',
  firstName: '',
  lastName: '',
  otherNames: '',
  email: '',
  phone: '',
  gender: '',
  qualification: '',
  specialization: '',
  hiredAt: '',
  userId: '',
})

async function refresh() {
  await load({ perPage: 100, ...(includeInactive.value ? {} : { isActive: true }) })
}

function openCreate() {
  editing.value = null
  formError.value = null
  Object.assign(form, { staffNumber: '', firstName: '', lastName: '', otherNames: '', email: '', phone: '', gender: '', qualification: '', specialization: '', hiredAt: '', userId: '' })
  void loadAccountOptions()
  modalOpen.value = true
}

function openEdit(teacher: Teacher) {
  editing.value = teacher
  formError.value = null
  Object.assign(form, {
    staffNumber: teacher.staffNumber,
    firstName: teacher.firstName,
    lastName: teacher.lastName,
    otherNames: teacher.otherNames ?? '',
    email: teacher.email ?? '',
    phone: teacher.phone ?? '',
    gender: teacher.gender ?? '',
    qualification: teacher.qualification ?? '',
    specialization: teacher.specialization ?? '',
    hiredAt: teacher.hiredAt ?? '',
    userId: teacher.userId ?? '',
  })
  void loadAccountOptions()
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
      ...(form.email ? { email: form.email } : {}),
      ...(form.phone ? { phone: form.phone } : {}),
      ...(form.gender ? { gender: form.gender as 'male' | 'female' | 'other' } : {}),
      ...(form.qualification ? { qualification: form.qualification } : {}),
      ...(form.specialization ? { specialization: form.specialization } : {}),
      ...(form.hiredAt ? { hiredAt: form.hiredAt } : {}),
      ...(form.userId
        ? { userId: form.userId }
        : editing.value
          ? { userId: null }
          : {}),
    }
    if (editing.value) {
      await peopleApi.updateTeacher(editing.value.id, body)
    } else {
      await peopleApi.createTeacher(body)
    }
    modalOpen.value = false
    await refresh()
  } catch (e) {
    formError.value = formatApiError(e)
  } finally {
    saving.value = false
  }
}

async function deactivate(teacher: Teacher) {
  if (!confirm(`Deactivate ${teacher.firstName} ${teacher.lastName}?`)) {
    return
  }
  try {
    await peopleApi.deactivateTeacher(teacher.id)
    await refresh()
  } catch (e) {
    error.value = formatApiError(e)
  }
}

onMounted(refresh)
</script>

<template>
  <div class="space-y-6">
    <VcsPageHeader title="Teachers" :description="`${total} teaching staff record(s). Each teacher is also on the Staff register for payroll, leave and contracts.`">
      <template v-if="canCreate" #actions>
        <VcsButton @click="openCreate">New teacher</VcsButton>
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
        <VcsLoadingState variant="rows" :count="4" label="Loading teachers" />
      </div>
    </VcsCard>
    <VcsCard v-else-if="items.length === 0" flush>
      <VcsEmptyState title="No teachers" description="No teaching staff records were found." />
    </VcsCard>
    <VcsTable v-else>
      <template #caption>Teachers</template>
      <template #header>
        <tr>
          <th scope="col">Staff no.</th>
          <th scope="col">Name</th>
          <th scope="col">Specialization</th>
          <th scope="col">Contact</th>
          <th v-if="canUpdate || canDelete" scope="col" class="text-right">Actions</th>
        </tr>
      </template>
      <tr v-for="teacher in items" :key="teacher.id">
        <td class="text-text-secondary">{{ teacher.staffNumber }}</td>
        <td class="font-medium text-text-primary">{{ teacher.firstName }} {{ teacher.lastName }}</td>
        <td class="text-text-secondary">{{ teacher.specialization || '—' }}</td>
        <td class="text-text-secondary">{{ teacher.email || '—' }}</td>
        <td v-if="canUpdate || canDelete" class="text-right">
          <div class="flex flex-wrap justify-end gap-2">
            <VcsButton v-if="canUpdate" size="sm" variant="ghost" @click="openEdit(teacher)">
              Edit
            </VcsButton>
            <VcsButton
              v-if="canDelete && teacher.isActive"
              size="sm"
              variant="danger"
              @click="deactivate(teacher)"
            >
              Deactivate
            </VcsButton>
          </div>
        </td>
      </tr>
    </VcsTable>

    <VcsModal
      :open="modalOpen"
      :title="editing ? 'Edit teacher' : 'New teacher'"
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
        <div class="grid gap-4 sm:grid-cols-3">
          <VcsInput v-model="form.email" label="Email" type="email" :maxlength="255" />
          <VcsInput v-model="form.phone" label="Phone" :maxlength="50" />
          <VcsSelect v-model="form.gender" label="Gender" :options="genderOptions" />
        </div>
        <div class="grid gap-4 sm:grid-cols-2">
          <VcsInput v-model="form.qualification" label="Qualification" :maxlength="255" />
          <VcsInput v-model="form.specialization" label="Specialization" :maxlength="255" />
        </div>
        <VcsInput v-model="form.hiredAt" label="Hired at" type="date" />
        <VcsSelect
          v-if="canLinkAccount"
          v-model="form.userId"
          label="Login account"
          :options="accountOptions"
        />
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
