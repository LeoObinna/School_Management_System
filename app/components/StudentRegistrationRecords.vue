<script setup lang="ts">
/**
 * Registration-form records for one pupil (Phase 2): background and
 * consents, family, health profile and emergency contacts. Each card is
 * shown only to roles holding its permission; health details are loaded
 * from their own endpoint and never come with the pupil record.
 */
import { peopleApi } from '~/services/people'
import { isFamilyHousehold } from '~/shared/utils/family-policy'
import { familiesApi, peopleRecordsApi } from '~/services/families'
import { useAuthStore } from '~/stores/auth'
import { formatApiError } from '~/utils/errors'
import type {
  FamilyListItem,
  Student,
  StudentEmergencyContact,
  StudentHealthProfile,
} from '~/shared/types'

const props = defineProps<{ student: Partial<Student> & { id: string } }>()
const emit = defineEmits<{ updated: [] }>()

const auth = useAuthStore()
const canUpdate = computed(() => auth.can('students.update'))
const canViewHealth = computed(() => auth.can('students.health.view'))
const canManageHealth = computed(() => auth.can('students.health.manage'))
const canViewFamilies = computed(() => auth.can('families.view'))
const canManageFamilies = computed(() => auth.can('families.manage'))

function display(value: string | null | undefined): string {
  return value?.trim() || '—'
}
function yesNo(value: boolean | null | undefined): string {
  if (value === null || value === undefined) return '—'
  return value ? 'Yes' : 'No'
}

const textareaClass =
  'w-full rounded-md border border-border-strong bg-surface px-3.5 py-3 text-body text-text-primary focus:border-brand-primary focus:outline-none focus:ring-2 focus:ring-brand-primary/25'

// --- Background & consents ------------------------------------------------
const backgroundOpen = ref(false)
const backgroundBusy = ref(false)
const backgroundError = ref<string | null>(null)
const background = reactive({
  stateOfOrigin: '',
  lga: '',
  homeLanguages: '',
  nin: '',
  previousSchool: '',
  previousClass: '',
  reasonForLeaving: '',
  portalManagedByParent: false,
  consentPhoto: false,
  consentExcursion: false,
  consentEmergencyTreatment: false,
})

function openBackground() {
  const s = props.student
  Object.assign(background, {
    stateOfOrigin: s.stateOfOrigin ?? '',
    lga: s.lga ?? '',
    homeLanguages: s.homeLanguages ?? '',
    nin: s.nin ?? '',
    previousSchool: s.previousSchool ?? '',
    previousClass: s.previousClass ?? '',
    reasonForLeaving: s.reasonForLeaving ?? '',
    portalManagedByParent: s.portalManagedByParent ?? false,
    consentPhoto: s.consentPhoto ?? false,
    consentExcursion: s.consentExcursion ?? false,
    consentEmergencyTreatment: s.consentEmergencyTreatment ?? false,
  })
  backgroundError.value = null
  backgroundOpen.value = true
}

async function saveBackground() {
  backgroundBusy.value = true
  backgroundError.value = null
  try {
    await peopleApi.updateStudent(props.student.id, { ...background })
    backgroundOpen.value = false
    emit('updated')
  } catch (e) {
    backgroundError.value = formatApiError(e)
  } finally {
    backgroundBusy.value = false
  }
}

// --- Family ---------------------------------------------------------------
const familyName = ref<string | null>(null)
const familyPickerOpen = ref(false)
const familySearch = ref('')
const familyResults = ref<FamilyListItem[]>([])
const familyBusy = ref(false)
const familyError = ref<string | null>(null)

async function loadFamilyName() {
  familyName.value = null
  if (!props.student.familyId || !canViewFamilies.value) return
  try {
    const family = await familiesApi.get(props.student.familyId)
    // A one-child household is not a family yet: no family number.
    familyName.value = isFamilyHousehold(family.students.map((st) => st.status))
      ? `${family.name} (${family.familyNumber})`
      : `${family.name} (household, one child)`
  } catch {
    familyName.value = null
  }
}

async function searchFamilies() {
  familyError.value = null
  try {
    // One-child households too: adding this pupil may make one a family.
    const page = await familiesApi.list({
      search: familySearch.value || undefined,
      households: 'all',
      perPage: 10,
    })
    familyResults.value = page.data
  } catch (e) {
    familyError.value = formatApiError(e)
  }
}

async function joinFamily(familyId: string) {
  familyBusy.value = true
  familyError.value = null
  try {
    await familiesApi.addMember(familyId, { kind: 'student', id: props.student.id })
    familyPickerOpen.value = false
    emit('updated')
  } catch (e) {
    familyError.value = formatApiError(e)
  } finally {
    familyBusy.value = false
  }
}

// --- Health ---------------------------------------------------------------
const health = ref<StudentHealthProfile | null>(null)
const healthError = ref<string | null>(null)
const healthOpen = ref(false)
const healthBusy = ref(false)
const healthForm = reactive({
  genotype: '',
  allergies: '',
  medicalConditions: '',
  medication: '',
  specialNeeds: '',
  immunisations: '' as '' | 'yes' | 'no',
  doctorName: '',
  doctorPhone: '',
  notes: '',
})

async function loadHealth() {
  if (!canViewHealth.value) return
  healthError.value = null
  try {
    health.value = await peopleRecordsApi.getHealth(props.student.id)
  } catch (e) {
    healthError.value = formatApiError(e)
  }
}

function openHealth() {
  const h = health.value
  Object.assign(healthForm, {
    genotype: h?.genotype ?? '',
    allergies: h?.allergies ?? '',
    medicalConditions: h?.medicalConditions ?? '',
    medication: h?.medication ?? '',
    specialNeeds: h?.specialNeeds ?? '',
    immunisations:
      h?.immunisationsUpToDate === true ? 'yes' : h?.immunisationsUpToDate === false ? 'no' : '',
    doctorName: h?.doctorName ?? '',
    doctorPhone: h?.doctorPhone ?? '',
    notes: h?.notes ?? '',
  })
  healthError.value = null
  healthOpen.value = true
}

async function saveHealth() {
  healthBusy.value = true
  healthError.value = null
  try {
    const { immunisations, ...rest } = healthForm
    health.value = await peopleRecordsApi.saveHealth(props.student.id, {
      ...rest,
      immunisationsUpToDate: immunisations === '' ? null : immunisations === 'yes',
    })
    healthOpen.value = false
  } catch (e) {
    healthError.value = formatApiError(e)
  } finally {
    healthBusy.value = false
  }
}

// --- Emergency contacts ---------------------------------------------------
const contacts = ref<StudentEmergencyContact[]>([])
const contactsError = ref<string | null>(null)
const contactOpen = ref(false)
const contactBusy = ref(false)
const editingContact = ref<StudentEmergencyContact | null>(null)
const contactForm = reactive({ name: '', relationship: '', phone: '', canCollect: false })

async function loadContacts() {
  contactsError.value = null
  try {
    contacts.value = await peopleRecordsApi.listEmergencyContacts(props.student.id)
  } catch (e) {
    contactsError.value = formatApiError(e)
  }
}

function openContact(contact: StudentEmergencyContact | null) {
  editingContact.value = contact
  Object.assign(contactForm, {
    name: contact?.name ?? '',
    relationship: contact?.relationship ?? '',
    phone: contact?.phone ?? '',
    canCollect: contact?.canCollect ?? false,
  })
  contactsError.value = null
  contactOpen.value = true
}

async function saveContact() {
  contactBusy.value = true
  contactsError.value = null
  try {
    if (editingContact.value) {
      await peopleRecordsApi.updateEmergencyContact(
        props.student.id,
        editingContact.value.id,
        { ...contactForm },
      )
    } else {
      await peopleRecordsApi.createEmergencyContact(props.student.id, {
        ...contactForm,
        sortOrder: contacts.value.length,
      })
    }
    contactOpen.value = false
    await loadContacts()
  } catch (e) {
    contactsError.value = formatApiError(e)
  } finally {
    contactBusy.value = false
  }
}

async function removeContact(contact: StudentEmergencyContact) {
  if (!confirm(`Remove ${contact.name} as an emergency contact?`)) return
  try {
    await peopleRecordsApi.deleteEmergencyContact(props.student.id, contact.id)
    await loadContacts()
  } catch (e) {
    contactsError.value = formatApiError(e)
  }
}

watch(
  () => props.student.familyId,
  () => void loadFamilyName(),
)
onMounted(() => {
  void loadFamilyName()
  void loadHealth()
  void loadContacts()
})
</script>

<template>
  <div class="mt-6 space-y-6">
    <VcsCard title="Background and consents">
      <template v-if="canUpdate" #actions>
        <VcsButton size="sm" variant="secondary" @click="openBackground">Edit</VcsButton>
      </template>
      <dl class="grid gap-x-6 gap-y-5 sm:grid-cols-2 lg:grid-cols-3">
        <div v-if="canViewFamilies">
          <dt class="text-caption uppercase tracking-wide text-text-muted">Family</dt>
          <dd class="mt-1 flex flex-wrap items-center gap-2 text-body-sm font-medium text-text-primary">
            <NuxtLink
              v-if="student.familyId && familyName"
              :to="`/families?open=${student.familyId}`"
              class="text-brand-primary hover:underline"
            >
              {{ familyName }}
            </NuxtLink>
            <span v-else>Not in a family</span>
            <VcsButton
              v-if="!student.familyId && canManageFamilies"
              size="sm"
              variant="ghost"
              @click="familyPickerOpen = true; searchFamilies()"
            >
              Add to family
            </VcsButton>
          </dd>
        </div>
        <div>
          <dt class="text-caption uppercase tracking-wide text-text-muted">State of origin / LGA</dt>
          <dd class="mt-1 text-body-sm font-medium text-text-primary">
            {{ display(student.stateOfOrigin) }}<span v-if="student.lga"> · {{ student.lga }}</span>
          </dd>
        </div>
        <div>
          <dt class="text-caption uppercase tracking-wide text-text-muted">Home language(s)</dt>
          <dd class="mt-1 text-body-sm font-medium text-text-primary">{{ display(student.homeLanguages) }}</dd>
        </div>
        <div>
          <dt class="text-caption uppercase tracking-wide text-text-muted">Previous school</dt>
          <dd class="mt-1 text-body-sm font-medium text-text-primary">
            {{ display(student.previousSchool) }}<span v-if="student.previousClass"> · {{ student.previousClass }}</span>
          </dd>
        </div>
        <div>
          <dt class="text-caption uppercase tracking-wide text-text-muted">Portal</dt>
          <dd class="mt-1 text-body-sm font-medium text-text-primary">
            {{ student.portalManagedByParent ? 'Managed by parent' : 'Pupil’s own login' }}
          </dd>
        </div>
        <div>
          <dt class="text-caption uppercase tracking-wide text-text-muted">Consents</dt>
          <dd class="mt-1 text-body-sm text-text-primary">
            Photos: {{ yesNo(student.consentPhoto) }} · Excursions: {{ yesNo(student.consentExcursion) }} ·
            Emergency treatment: {{ yesNo(student.consentEmergencyTreatment) }}
          </dd>
        </div>
      </dl>
    </VcsCard>

    <VcsCard v-if="canViewHealth" title="Health">
      <template v-if="canManageHealth" #actions>
        <VcsButton size="sm" variant="secondary" @click="openHealth">Edit</VcsButton>
      </template>
      <p v-if="healthError && !healthOpen" class="text-body-sm text-danger">{{ healthError }}</p>
      <dl v-else-if="health" class="grid gap-x-6 gap-y-5 sm:grid-cols-2 lg:grid-cols-3">
        <div>
          <dt class="text-caption uppercase tracking-wide text-text-muted">Allergies</dt>
          <dd class="mt-1 whitespace-pre-line text-body-sm font-medium text-text-primary">{{ display(health.allergies) }}</dd>
        </div>
        <div>
          <dt class="text-caption uppercase tracking-wide text-text-muted">Medical conditions</dt>
          <dd class="mt-1 whitespace-pre-line text-body-sm font-medium text-text-primary">{{ display(health.medicalConditions) }}</dd>
        </div>
        <div>
          <dt class="text-caption uppercase tracking-wide text-text-muted">Medication at school</dt>
          <dd class="mt-1 whitespace-pre-line text-body-sm font-medium text-text-primary">{{ display(health.medication) }}</dd>
        </div>
        <div>
          <dt class="text-caption uppercase tracking-wide text-text-muted">Special needs</dt>
          <dd class="mt-1 whitespace-pre-line text-body-sm font-medium text-text-primary">{{ display(health.specialNeeds) }}</dd>
        </div>
        <div>
          <dt class="text-caption uppercase tracking-wide text-text-muted">Genotype / immunisations</dt>
          <dd class="mt-1 text-body-sm font-medium text-text-primary">
            {{ display(health.genotype) }} · Up to date: {{ yesNo(health.immunisationsUpToDate) }}
          </dd>
        </div>
        <div>
          <dt class="text-caption uppercase tracking-wide text-text-muted">Doctor or hospital</dt>
          <dd class="mt-1 text-body-sm font-medium text-text-primary">
            {{ display(health.doctorName) }}<span v-if="health.doctorPhone"> · {{ health.doctorPhone }}</span>
          </dd>
        </div>
      </dl>
    </VcsCard>

    <VcsCard title="Emergency contacts">
      <template v-if="canUpdate" #actions>
        <VcsButton size="sm" variant="secondary" @click="openContact(null)">Add contact</VcsButton>
      </template>
      <p class="mb-3 text-body-sm text-text-secondary">
        People to call when no guardian can be reached. Guardians are listed separately.
      </p>
      <p v-if="contactsError && !contactOpen" class="text-body-sm text-danger">{{ contactsError }}</p>
      <p v-if="contacts.length === 0" class="text-body-sm text-text-muted">No emergency contacts recorded.</p>
      <ul v-else class="divide-y divide-border-default">
        <li
          v-for="contact in contacts"
          :key="contact.id"
          class="flex flex-wrap items-center justify-between gap-3 py-3"
        >
          <div>
            <p class="text-body-sm font-medium text-text-primary">
              {{ contact.name }} <span class="font-normal text-text-secondary">· {{ contact.relationship }}</span>
            </p>
            <p class="text-body-sm text-text-secondary">
              {{ contact.phone }} · {{ contact.canCollect ? 'May collect the child' : 'May not collect the child' }}
            </p>
          </div>
          <div v-if="canUpdate" class="flex gap-2">
            <VcsButton size="sm" variant="ghost" @click="openContact(contact)">Edit</VcsButton>
            <VcsButton size="sm" variant="danger" @click="removeContact(contact)">Remove</VcsButton>
          </div>
        </li>
      </ul>
    </VcsCard>

    <VcsModal :open="backgroundOpen" title="Background and consents" size="lg" @close="backgroundOpen = false">
      <form class="space-y-4" @submit.prevent="saveBackground">
        <p v-if="backgroundError" class="rounded-md bg-danger/10 p-3 text-body-sm text-danger">{{ backgroundError }}</p>
        <div class="grid gap-4 sm:grid-cols-3">
          <VcsInput v-model="background.stateOfOrigin" label="State of origin" :maxlength="100" />
          <VcsInput v-model="background.lga" label="Local government area" :maxlength="100" />
          <VcsInput v-model="background.homeLanguages" label="Home language(s)" :maxlength="200" />
        </div>
        <div class="grid gap-4 sm:grid-cols-3">
          <VcsInput v-model="background.nin" label="NIN, if any (11 digits)" inputmode="numeric" :maxlength="11" />
          <VcsInput v-model="background.previousSchool" label="Previous school" :maxlength="200" />
          <VcsInput v-model="background.previousClass" label="Last class completed" :maxlength="100" />
        </div>
        <VcsInput v-model="background.reasonForLeaving" label="Reason for leaving previous school" :maxlength="500" />
        <fieldset class="space-y-2">
          <legend class="text-body-sm font-semibold text-text-primary">Portal and consents</legend>
          <label class="flex items-center gap-2 text-body-sm text-text-primary">
            <input v-model="background.portalManagedByParent" type="checkbox" class="h-4 w-4 accent-brand-primary">
            Portal managed by the parent (crèche to Primary 3)
          </label>
          <label class="flex items-center gap-2 text-body-sm text-text-primary">
            <input v-model="background.consentPhoto" type="checkbox" class="h-4 w-4 accent-brand-primary">
            Photos may appear in the gallery, website and social media
          </label>
          <label class="flex items-center gap-2 text-body-sm text-text-primary">
            <input v-model="background.consentExcursion" type="checkbox" class="h-4 w-4 accent-brand-primary">
            May go on supervised excursions
          </label>
          <label class="flex items-center gap-2 text-body-sm text-text-primary">
            <input v-model="background.consentEmergencyTreatment" type="checkbox" class="h-4 w-4 accent-brand-primary">
            Emergency medical treatment if no guardian can be reached
          </label>
        </fieldset>
      </form>
      <template #footer>
        <VcsButton variant="secondary" @click="backgroundOpen = false">Cancel</VcsButton>
        <VcsButton :loading="backgroundBusy" @click="saveBackground">Save</VcsButton>
      </template>
    </VcsModal>

    <VcsModal :open="healthOpen" title="Health" size="lg" @close="healthOpen = false">
      <form class="space-y-4" @submit.prevent="saveHealth">
        <p v-if="healthError" class="rounded-md bg-danger/10 p-3 text-body-sm text-danger">{{ healthError }}</p>
        <label class="block space-y-1.5">
          <span class="block text-body-sm font-semibold text-text-primary">Allergies (write None if none)</span>
          <textarea v-model="healthForm.allergies" rows="2" maxlength="1000" :class="textareaClass" />
        </label>
        <label class="block space-y-1.5">
          <span class="block text-body-sm font-semibold text-text-primary">Medical conditions (write None if none)</span>
          <textarea v-model="healthForm.medicalConditions" rows="2" maxlength="1000" :class="textareaClass" />
        </label>
        <div class="grid gap-4 sm:grid-cols-2">
          <VcsInput v-model="healthForm.medication" label="Medication taken at school" :maxlength="1000" />
          <VcsInput v-model="healthForm.specialNeeds" label="Special educational needs" :maxlength="1000" />
        </div>
        <div class="grid gap-4 sm:grid-cols-2">
          <VcsInput v-model="healthForm.genotype" label="Genotype" :maxlength="10" />
          <VcsSelect
            v-model="healthForm.immunisations"
            label="Immunisations up to date?"
            :options="[
              { label: 'Not recorded', value: '' },
              { label: 'Yes', value: 'yes' },
              { label: 'No', value: 'no' },
            ]"
          />
        </div>
        <div class="grid gap-4 sm:grid-cols-2">
          <VcsInput v-model="healthForm.doctorName" label="Family doctor or hospital" :maxlength="150" />
          <VcsInput v-model="healthForm.doctorPhone" label="Doctor’s phone" type="tel" :maxlength="50" />
        </div>
        <label class="block space-y-1.5">
          <span class="block text-body-sm font-semibold text-text-primary">Notes</span>
          <textarea v-model="healthForm.notes" rows="2" maxlength="2000" :class="textareaClass" />
        </label>
      </form>
      <template #footer>
        <VcsButton variant="secondary" @click="healthOpen = false">Cancel</VcsButton>
        <VcsButton :loading="healthBusy" @click="saveHealth">Save</VcsButton>
      </template>
    </VcsModal>

    <VcsModal
      :open="contactOpen"
      :title="editingContact ? 'Edit emergency contact' : 'Add emergency contact'"
      @close="contactOpen = false"
    >
      <form class="space-y-4" @submit.prevent="saveContact">
        <p v-if="contactsError" class="rounded-md bg-danger/10 p-3 text-body-sm text-danger">{{ contactsError }}</p>
        <VcsInput v-model="contactForm.name" label="Name" required :maxlength="150" />
        <div class="grid gap-4 sm:grid-cols-2">
          <VcsInput v-model="contactForm.relationship" label="Relationship" required :maxlength="50" />
          <VcsInput v-model="contactForm.phone" label="Phone" type="tel" required :maxlength="50" />
        </div>
        <label class="flex items-center gap-2 text-body-sm text-text-primary">
          <input v-model="contactForm.canCollect" type="checkbox" class="h-4 w-4 accent-brand-primary">
          May collect the child from school
        </label>
      </form>
      <template #footer>
        <VcsButton variant="secondary" @click="contactOpen = false">Cancel</VcsButton>
        <VcsButton :loading="contactBusy" @click="saveContact">Save</VcsButton>
      </template>
    </VcsModal>

    <VcsModal :open="familyPickerOpen" title="Add to a family" @close="familyPickerOpen = false">
      <div class="space-y-4">
        <p class="text-body-sm text-text-secondary">
          The pupil’s guardians who have no family yet are added too.
        </p>
        <form class="flex gap-2" @submit.prevent="searchFamilies">
          <div class="flex-1">
            <VcsInput v-model="familySearch" label="Search families" placeholder="Name or FAM number" />
          </div>
          <VcsButton type="submit" variant="secondary" class="self-end">Search</VcsButton>
        </form>
        <p v-if="familyError" class="text-body-sm text-danger">{{ familyError }}</p>
        <p v-if="familyResults.length === 0" class="text-body-sm text-text-muted">
          No families found. Create one on the Families page.
        </p>
        <ul v-else class="divide-y divide-border-default">
          <li v-for="family in familyResults" :key="family.id" class="flex items-center justify-between gap-3 py-2">
            <span class="text-body-sm text-text-primary">
              {{ family.name }}
              <span class="text-text-secondary">
                · {{ family.isFamily ? family.familyNumber : 'one child, becomes a family' }} · {{ family.studentCount }} pupil(s)
              </span>
            </span>
            <VcsButton size="sm" :loading="familyBusy" @click="joinFamily(family.id)">Add</VcsButton>
          </li>
        </ul>
      </div>
    </VcsModal>
  </div>
</template>
