<script setup lang="ts">
import { useAuthStore } from '~/stores/auth'
import { peopleApi } from '~/services/people'
import { peopleRecordsApi } from '~/services/families'
import { formatPhone } from '~/shared/utils/phone'
import { usePaginated } from '~/composables/usePaginated'
import { formatApiError } from '~/utils/errors'
import type { EmploymentType, StaffHrRecord, StaffProfile } from '~/shared/types'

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
const canViewHr = computed(() => auth.can('staff.hr_records.view'))
const canManageHr = computed(() => auth.can('staff.hr_records.manage'))

const employmentOptions = [
  { label: '—', value: '' },
  { label: 'Full-time', value: 'full_time' },
  { label: 'Part-time', value: 'part_time' },
  { label: 'Contract', value: 'contract' },
]
const categoryFilter = ref<'' | 'teaching' | 'non_teaching'>('')
const categoryTabs = [
  { label: 'Everyone', value: '' },
  { label: 'Teaching', value: 'teaching' },
  { label: 'Non-teaching', value: 'non_teaching' },
] as const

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
  title: '',
  address: '',
  whatsappPhone: '',
  employmentType: '',
  qualification: '',
  trcnNumber: '',
  previousEmployer: '',
  yearsExperience: '',
})
const emptyForm = { ...form }

async function refresh() {
  await load({
    perPage: 100,
    ...(includeInactive.value ? {} : { isActive: true }),
    ...(categoryFilter.value ? { staffCategory: categoryFilter.value } : {}),
  })
}

function openCreate() {
  editing.value = null
  formError.value = null
  Object.assign(form, emptyForm)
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
    title: staff.title ?? '',
    address: staff.address ?? '',
    whatsappPhone: staff.whatsappPhone ?? '',
    employmentType: staff.employmentType ?? '',
    qualification: staff.qualification ?? '',
    trcnNumber: staff.trcnNumber ?? '',
    previousEmployer: staff.previousEmployer ?? '',
    yearsExperience: staff.yearsExperience === null ? '' : String(staff.yearsExperience),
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
      // Clearable fields: '' clears the stored value on edit.
      title: form.title,
      address: form.address,
      whatsappPhone: form.whatsappPhone,
      employmentType: (form.employmentType || null) as EmploymentType | null,
      qualification: form.qualification,
      trcnNumber: form.trcnNumber,
      previousEmployer: form.previousEmployer,
      yearsExperience: form.yearsExperience === '' ? null : Number(form.yearsExperience),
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

// --- HR record (NIN, bank, pension, next of kin, guarantor) ----------------
const hrOpen = ref(false)
const hrStaff = ref<StaffProfile | null>(null)
const hrBusy = ref(false)
const hrError = ref<string | null>(null)
const hrErrorEl = ref<HTMLElement | null>(null)
const hrFields = [
  'dateOfBirth', 'maritalStatus', 'stateOfOrigin', 'lga', 'nin',
  'bankName', 'bankAccountName', 'bankAccountNumber', 'tin', 'pensionPfa', 'pensionRsaPin',
  'nextOfKinName', 'nextOfKinRelationship', 'nextOfKinPhone', 'nextOfKinAddress',
  'guarantorName', 'guarantorPhone', 'guarantorAddress',
  'bloodGroup', 'genotype', 'medicalNotes',
] as const
type HrField = (typeof hrFields)[number]
const hrForm = reactive(
  Object.fromEntries(hrFields.map((f) => [f, ''])) as Record<HrField, string>,
)

async function openHr(staff: StaffProfile) {
  hrStaff.value = staff
  hrError.value = null
  hrOpen.value = true
  try {
    const record: StaffHrRecord = await peopleRecordsApi.getStaffHrRecord(staff.id)
    for (const f of hrFields) hrForm[f] = record[f] ?? ''
  } catch (e) {
    hrError.value = formatApiError(e)
  }
}

async function saveHr() {
  if (!hrStaff.value) return
  hrBusy.value = true
  hrError.value = null
  try {
    await peopleRecordsApi.saveStaffHrRecord(hrStaff.value.id, {
      ...hrForm,
      dateOfBirth: hrForm.dateOfBirth || null,
    })
    hrOpen.value = false
  } catch (e) {
    hrError.value = formatApiError(e)
    // The form is long: bring the message into view.
    await nextTick()
    hrErrorEl.value?.scrollIntoView({ block: 'nearest', behavior: 'smooth' })
  } finally {
    hrBusy.value = false
  }
}

onMounted(refresh)
</script>

<template>
  <div class="space-y-6">
    <VcsPageHeader
      title="Staff"
      :description="`${total} staff record(s). Every staff member is listed here for payroll, leave and contracts. Add teachers on the Teachers page.`"
    >
      <template v-if="canCreate" #actions>
        <VcsButton @click="openCreate">New non-teaching staff</VcsButton>
      </template>
    </VcsPageHeader>

    <div class="flex flex-wrap items-center justify-between gap-3">
      <div class="inline-flex rounded-md border border-border-default p-1" role="group" aria-label="Filter staff">
        <button
          v-for="tab in categoryTabs"
          :key="tab.value"
          type="button"
          class="rounded px-3 py-1.5 text-body-sm"
          :class="categoryFilter === tab.value ? 'bg-brand-primary text-white' : 'text-text-secondary hover:text-text-primary'"
          :aria-pressed="categoryFilter === tab.value"
          @click="categoryFilter = tab.value; refresh()"
        >
          {{ tab.label }}
        </button>
      </div>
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
      <VcsEmptyState title="No staff" description="No staff records match this filter." />
    </VcsCard>
    <VcsTable v-else>
      <template #caption>Staff register</template>
      <template #header>
        <tr>
          <th scope="col">Staff no.</th>
          <th scope="col">Name</th>
          <th scope="col">Role / dept</th>
          <th scope="col">Contact</th>
          <th v-if="canUpdate || canDelete || canViewHr" scope="col" class="text-right">Actions</th>
        </tr>
      </template>
      <tr v-for="staff in items" :key="staff.id">
        <td class="text-text-secondary">{{ staff.staffNumber }}</td>
        <td class="font-medium text-text-primary">
          {{ staff.firstName }} {{ staff.lastName }}
          <VcsBadge v-if="staff.staffCategory === 'teaching'" tone="info" class="ml-1">Teaching</VcsBadge>
        </td>
        <td class="text-text-secondary">
          {{ staff.jobTitle || '—' }}<span v-if="staff.department"> · {{ staff.department }}</span>
        </td>
        <td class="text-text-secondary">{{ staff.phone ? formatPhone(staff.phone) : staff.email || '—' }}</td>
        <td v-if="canUpdate || canDelete || canViewHr" class="text-right">
          <div class="flex flex-wrap justify-end gap-2">
            <VcsButton v-if="canViewHr" size="sm" variant="ghost" @click="openHr(staff)">
              HR record
            </VcsButton>
            <VcsButton v-if="canUpdate" size="sm" variant="ghost" @click="openEdit(staff)">
              Edit
            </VcsButton>
            <VcsButton
              v-if="canDelete && staff.isActive && staff.staffCategory !== 'teaching'"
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
        <div class="grid gap-4 sm:grid-cols-3">
          <VcsInput v-model="form.title" label="Title" placeholder="Mr / Mrs / Dr" :maxlength="30" />
          <VcsInput v-model="form.whatsappPhone" label="WhatsApp, if different" type="tel" :maxlength="50" />
          <VcsInput v-model="form.hiredAt" label="Start date" type="date" />
        </div>
        <VcsInput v-model="form.address" label="Home address" :maxlength="2000" />
        <div class="grid gap-4 sm:grid-cols-3">
          <VcsSelect v-model="form.employmentType" label="Employment type" :options="employmentOptions" />
          <VcsInput v-model="form.qualification" label="Highest qualification" :maxlength="255" />
          <VcsInput v-model="form.trcnNumber" label="TRCN number" :maxlength="50" />
        </div>
        <div class="grid gap-4 sm:grid-cols-2">
          <VcsInput v-model="form.previousEmployer" label="Previous employer" :maxlength="200" />
          <VcsInput v-model="form.yearsExperience" label="Years of experience" type="number" inputmode="numeric" />
        </div>
        <p v-if="editing?.staffCategory === 'teaching'" class="text-caption text-text-muted">
          Name, contact and staff-number changes are copied to this person’s teacher record.
        </p>
      </form>
      <template #footer>
        <VcsButton variant="secondary" @click="modalOpen = false">Cancel</VcsButton>
        <VcsButton :loading="saving" @click="submit">
          {{ saving ? 'Saving…' : 'Save' }}
        </VcsButton>
      </template>
    </VcsModal>

    <VcsModal
      :open="hrOpen"
      :title="hrStaff ? `HR record · ${hrStaff.firstName} ${hrStaff.lastName}` : 'HR record'"
      size="lg"
      @close="hrOpen = false"
    >
      <form class="space-y-5" @submit.prevent="saveHr">
        <p
          v-if="hrError"
          ref="hrErrorEl"
          role="alert"
          class="rounded-md bg-danger/10 p-3 text-body-sm text-danger"
        >
          {{ hrError }}
        </p>
        <p class="text-body-sm text-text-secondary">
          Only HR and administrators can see this record. Changes are logged by field name, never by value.
        </p>
        <fieldset :disabled="!canManageHr" class="space-y-5">
          <section class="space-y-3">
            <h3 class="text-h6 text-text-primary">Personal</h3>
            <div class="grid gap-4 sm:grid-cols-3">
              <VcsInput v-model="hrForm.dateOfBirth" label="Date of birth" type="date" />
              <VcsInput v-model="hrForm.maritalStatus" label="Marital status" :maxlength="30" />
              <VcsInput v-model="hrForm.nin" label="NIN (11 digits)" inputmode="numeric" :maxlength="11" />
            </div>
            <div class="grid gap-4 sm:grid-cols-4">
              <VcsInput v-model="hrForm.stateOfOrigin" label="State of origin" :maxlength="100" />
              <VcsInput v-model="hrForm.lga" label="LGA" :maxlength="100" />
              <VcsInput v-model="hrForm.bloodGroup" label="Blood group" :maxlength="10" />
              <VcsInput v-model="hrForm.genotype" label="Genotype" :maxlength="10" />
            </div>
            <VcsInput v-model="hrForm.medicalNotes" label="Medical conditions the school should know" :maxlength="2000" />
          </section>
          <section class="space-y-3">
            <h3 class="text-h6 text-text-primary">Salary payment</h3>
            <div class="grid gap-4 sm:grid-cols-3">
              <VcsInput v-model="hrForm.bankName" label="Bank" :maxlength="100" />
              <VcsInput v-model="hrForm.bankAccountName" label="Account name" :maxlength="150" />
              <VcsInput v-model="hrForm.bankAccountNumber" label="Account number (NUBAN)" inputmode="numeric" :maxlength="10" />
            </div>
            <div class="grid gap-4 sm:grid-cols-3">
              <VcsInput v-model="hrForm.tin" label="Tax ID (TIN)" :maxlength="30" />
              <VcsInput v-model="hrForm.pensionPfa" label="Pension fund administrator" :maxlength="150" />
              <VcsInput v-model="hrForm.pensionRsaPin" label="RSA PIN" :maxlength="30" />
            </div>
          </section>
          <section class="space-y-3">
            <h3 class="text-h6 text-text-primary">Next of kin</h3>
            <div class="grid gap-4 sm:grid-cols-3">
              <VcsInput v-model="hrForm.nextOfKinName" label="Name" :maxlength="150" />
              <VcsInput v-model="hrForm.nextOfKinRelationship" label="Relationship" :maxlength="50" />
              <VcsInput v-model="hrForm.nextOfKinPhone" label="Phone" type="tel" :maxlength="50" />
            </div>
            <VcsInput v-model="hrForm.nextOfKinAddress" label="Address" :maxlength="500" />
          </section>
          <section class="space-y-3">
            <h3 class="text-h6 text-text-primary">Guarantor</h3>
            <div class="grid gap-4 sm:grid-cols-2">
              <VcsInput v-model="hrForm.guarantorName" label="Name" :maxlength="150" />
              <VcsInput v-model="hrForm.guarantorPhone" label="Phone" type="tel" :maxlength="50" />
            </div>
            <VcsInput v-model="hrForm.guarantorAddress" label="Address" :maxlength="500" />
          </section>
        </fieldset>
      </form>
      <template #footer>
        <VcsButton variant="secondary" @click="hrOpen = false">{{ canManageHr ? 'Cancel' : 'Close' }}</VcsButton>
        <VcsButton v-if="canManageHr" :loading="hrBusy" @click="saveHr">Save</VcsButton>
      </template>
    </VcsModal>
  </div>
</template>
