<script setup lang="ts">
import { accountContact } from '~/utils/contact'
import { useAuthStore } from '~/stores/auth'
import { peopleApi } from '~/services/people'
import { usersApi } from '~/services/users'
import { usePaginated } from '~/composables/usePaginated'
import { formatApiError } from '~/utils/errors'
import type { Parent, UserListItem } from '~/shared/types'

definePageMeta({ layout: 'staff', permissions: ['parents.view'] })

const genderOptions = [
  { label: '—', value: '' },
  { label: 'Male', value: 'male' },
  { label: 'Female', value: 'female' },
  { label: 'Other', value: 'other' },
]

const auth = useAuthStore()
const canCreate = computed(() => auth.can('parents.create'))
const canUpdate = computed(() => auth.can('parents.update'))
const canLinkAccount = computed(() => auth.can('users.view'))

/**
 * Login-account picker. Guardians need a linked user account before they
 * can sign in to the parent portal, so admins choose one here (created
 * from Login accounts if it does not exist yet).
 */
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
    // The picker is optional; keep the record form usable if the list
    // endpoint is unavailable.
  }
}

const { items, total, loading, error, load } = usePaginated<Parent>(peopleApi.listParents)
const includeInactive = ref(false)

const modalOpen = ref(false)
const editing = ref<Parent | null>(null)
const saving = ref(false)
const formError = ref<string | null>(null)
const form = reactive({
  firstName: '',
  lastName: '',
  otherNames: '',
  email: '',
  phone: '',
  gender: '',
  occupation: '',
  address: '',
  userId: '',
  title: '',
  whatsappPhone: '',
  employer: '',
  employerAddress: '',
  staffProfileId: '',
})

// "Also a staff member of this school?" links the guardian to the staff
// register (Form B). Only shown to users who can see the staff list.
const canLinkStaff = computed(() => auth.can('staff.view'))
const staffOptions = ref<Array<{ label: string; value: string }>>([
  { label: 'Not a staff member', value: '' },
])
async function loadStaffOptions() {
  if (!canLinkStaff.value || staffOptions.value.length > 1) return
  try {
    const page = await peopleApi.listStaff({ perPage: 100, isActive: true })
    staffOptions.value = [
      { label: 'Not a staff member', value: '' },
      ...page.data.map((s) => ({
        label: `${s.firstName} ${s.lastName} · ${s.staffNumber}`,
        value: s.id,
      })),
    ]
  } catch {
    // The field stays at "Not a staff member" if the list cannot load.
  }
}

async function refresh() {
  await load({ perPage: 100, ...(includeInactive.value ? {} : { isActive: true }) })
}

function openCreate() {
  editing.value = null
  formError.value = null
  Object.assign(form, { firstName: '', lastName: '', otherNames: '', email: '', phone: '', gender: '', occupation: '', address: '', userId: '', title: '', whatsappPhone: '', employer: '', employerAddress: '', staffProfileId: '' })
  void loadAccountOptions()
  void loadStaffOptions()
  modalOpen.value = true
}

function openEdit(parent: Parent) {
  editing.value = parent
  formError.value = null
  Object.assign(form, {
    firstName: parent.firstName,
    lastName: parent.lastName,
    otherNames: parent.otherNames ?? '',
    email: parent.email ?? '',
    phone: parent.phone ?? '',
    gender: parent.gender ?? '',
    occupation: parent.occupation ?? '',
    address: parent.address ?? '',
    userId: parent.userId ?? '',
    title: parent.title ?? '',
    whatsappPhone: parent.whatsappPhone ?? '',
    employer: parent.employer ?? '',
    employerAddress: parent.employerAddress ?? '',
    staffProfileId: parent.staffProfileId ?? '',
  })
  void loadAccountOptions()
  void loadStaffOptions()
  modalOpen.value = true
}

async function submit() {
  saving.value = true
  formError.value = null
  try {
    const body = {
      firstName: form.firstName,
      lastName: form.lastName,
      ...(form.otherNames ? { otherNames: form.otherNames } : {}),
      ...(form.email ? { email: form.email } : {}),
      ...(form.phone ? { phone: form.phone } : {}),
      ...(form.gender ? { gender: form.gender as 'male' | 'female' | 'other' } : {}),
      ...(form.occupation ? { occupation: form.occupation } : {}),
      ...(form.address ? { address: form.address } : {}),
      title: form.title,
      whatsappPhone: form.whatsappPhone,
      employer: form.employer,
      employerAddress: form.employerAddress,
      ...(canLinkStaff.value ? { staffProfileId: form.staffProfileId || null } : {}),
      // An empty picker clears the link on edit; it is omitted on create.
      ...(form.userId
        ? { userId: form.userId }
        : editing.value
          ? { userId: null }
          : {}),
    }
    if (editing.value) {
      await peopleApi.updateParent(editing.value.id, body)
    } else {
      await peopleApi.createParent(body)
    }
    modalOpen.value = false
    await refresh()
  } catch (e) {
    formError.value = formatApiError(e)
  } finally {
    saving.value = false
  }
}

async function deactivate(parent: Parent) {
  if (!confirm(`Deactivate ${parent.firstName} ${parent.lastName}?`)) {
    return
  }
  try {
    await peopleApi.deactivateParent(parent.id)
    await refresh()
  } catch (e) {
    error.value = formatApiError(e)
  }
}

onMounted(refresh)
</script>

<template>
  <div class="space-y-6">
    <VcsPageHeader
      title="Parents & guardians"
      :description="`${total} parent and guardian record(s).`"
    >
      <template v-if="canCreate" #actions>
        <VcsButton @click="openCreate">New parent</VcsButton>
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
        <VcsLoadingState variant="rows" :count="4" label="Loading parents" />
      </div>
    </VcsCard>
    <VcsCard v-else-if="items.length === 0" flush>
      <VcsEmptyState title="No parents" description="No parent or guardian records were found." />
    </VcsCard>
    <VcsTable v-else>
      <template #caption>Parents and guardians</template>
      <template #header>
        <tr>
          <th scope="col">Name</th>
          <th scope="col">Contact</th>
          <th scope="col">Occupation</th>
          <th v-if="canUpdate" scope="col" class="text-right">Actions</th>
        </tr>
      </template>
      <tr v-for="parent in items" :key="parent.id">
        <td>
          <p class="font-medium text-text-primary">{{ parent.firstName }} {{ parent.lastName }}</p>
          <p class="mt-1 text-caption text-text-muted">{{ parent.gender || '—' }}</p>
        </td>
        <td class="text-text-secondary">
          <p>{{ parent.email || '—' }}</p>
          <p class="mt-1 text-caption text-text-muted">{{ parent.phone || '—' }}</p>
        </td>
        <td class="text-text-secondary">{{ parent.occupation || '—' }}</td>
        <td v-if="canUpdate" class="text-right">
          <div class="flex flex-wrap justify-end gap-2">
            <VcsButton size="sm" variant="ghost" @click="openEdit(parent)">Edit</VcsButton>
            <VcsButton
              v-if="parent.isActive"
              size="sm"
              variant="danger"
              @click="deactivate(parent)"
            >
              Deactivate
            </VcsButton>
          </div>
        </td>
      </tr>
    </VcsTable>

    <VcsModal
      :open="modalOpen"
      :title="editing ? 'Edit parent' : 'New parent'"
      size="lg"
      @close="modalOpen = false"
    >
      <form class="space-y-4" @submit.prevent="submit">
        <p v-if="formError" class="rounded-md bg-danger/10 p-3 text-body-sm text-danger">
          {{ formError }}
        </p>
        <div class="grid gap-4 sm:grid-cols-4">
          <VcsInput v-model="form.title" label="Title" placeholder="Mr / Mrs / Dr" :maxlength="30" />
          <VcsInput v-model="form.firstName" label="First name" required :maxlength="150" />
          <VcsInput v-model="form.lastName" label="Last name" required :maxlength="150" />
          <VcsInput v-model="form.otherNames" label="Other names" :maxlength="150" />
        </div>
        <div class="grid gap-4 sm:grid-cols-3">
          <VcsInput v-model="form.email" label="Email" type="email" :maxlength="255" />
          <VcsInput v-model="form.phone" label="Phone (main login)" type="tel" :maxlength="50" />
          <VcsSelect v-model="form.gender" label="Gender" :options="genderOptions" />
        </div>
        <div class="grid gap-4 sm:grid-cols-3">
          <VcsInput v-model="form.whatsappPhone" label="WhatsApp, if different" type="tel" :maxlength="50" />
          <VcsInput v-model="form.occupation" label="Occupation" :maxlength="150" />
          <VcsInput v-model="form.employer" label="Employer" :maxlength="150" />
        </div>
        <VcsInput v-model="form.employerAddress" label="Office address" :maxlength="500" />
        <VcsSelect
          v-if="canLinkStaff"
          v-model="form.staffProfileId"
          label="Also a staff member of this school?"
          :options="staffOptions"
        />
        <VcsSelect
          v-if="canLinkAccount"
          v-model="form.userId"
          label="Login account"
          :options="accountOptions"
        />
        <label class="block space-y-1.5">
          <span class="block text-body-sm font-semibold text-text-primary">Address</span>
          <textarea
            v-model="form.address"
            rows="2"
            :maxlength="2000"
            class="w-full rounded-md border border-border-strong bg-surface px-3.5 py-3 text-body text-text-primary focus:border-brand-primary focus:outline-none focus:ring-2 focus:ring-brand-primary/25"
          />
        </label>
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
