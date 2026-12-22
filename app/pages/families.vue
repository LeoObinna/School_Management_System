<script setup lang="ts">
/**
 * Families (Phase 2): one household record per family, grouping siblings
 * and their guardians for the combined termly bill and shared contact
 * preferences. Every household keeps a record, but only one with two or
 * more registered pupils is a family; one-child households are listed
 * only when staff ask for them (e.g. to add a newly enrolled sibling).
 */
import { useAuthStore } from '~/stores/auth'
import { familiesApi } from '~/services/families'
import { peopleApi } from '~/services/people'
import { usePaginated } from '~/composables/usePaginated'
import { formatApiError } from '~/utils/errors'
import { formatPhone } from '~/shared/utils/phone'
import { isFamilyHousehold } from '~/shared/utils/family-policy'
import type {
  FamilyChannel,
  FamilyDetail,
  FamilyListItem,
  Parent,
  Student,
} from '~/shared/types'

definePageMeta({ layout: 'staff', permissions: ['families.view'] })

const auth = useAuthStore()
const canManage = computed(() => auth.can('families.manage'))
const canSeeBill = computed(() => auth.can('invoices.view'))
const route = useRoute()

const { items, total, loading, error, load } = usePaginated<FamilyListItem>(familiesApi.list)
const search = ref('')
const showOneChild = ref(false)

async function refresh() {
  await load({
    perPage: 100,
    households: showOneChild.value ? 'all' : 'families',
    ...(search.value ? { search: search.value } : {}),
  })
}
watch(showOneChild, refresh)


const channelOptions = [
  { label: 'Not set', value: '' },
  { label: 'WhatsApp', value: 'whatsapp' },
  { label: 'SMS', value: 'sms' },
  { label: 'Phone call', value: 'call' },
  { label: 'Email', value: 'email' },
]
function localDate(iso: string): string {
  return new Date(iso).toLocaleDateString('en-NG', { day: 'numeric', month: 'short', year: 'numeric' })
}

const channelLabel: Record<FamilyChannel, string> = {
  whatsapp: 'WhatsApp',
  sms: 'SMS',
  call: 'Phone call',
  email: 'Email',
}

// --- Create / edit ----------------------------------------------------------
const formOpen = ref(false)
const formBusy = ref(false)
const formError = ref<string | null>(null)
const editingId = ref<string | null>(null)
const form = reactive({
  name: '',
  address: '',
  billingParentId: '',
  preferredChannel: '',
  preferredLanguage: '',
  messagingConsent: false,
  feePolicyAccepted: false,
  custodyOrder: false,
  custodyNotes: '',
  notes: '',
})

function openCreate() {
  editingId.value = null
  formError.value = null
  Object.assign(form, {
    name: '',
    address: '',
    billingParentId: '',
    preferredChannel: '',
    preferredLanguage: '',
    messagingConsent: false,
    feePolicyAccepted: false,
    custodyOrder: false,
    custodyNotes: '',
    notes: '',
  })
  formOpen.value = true
}

function openEdit(family: FamilyDetail) {
  editingId.value = family.id
  formError.value = null
  Object.assign(form, {
    name: family.name,
    address: family.address ?? '',
    billingParentId: family.billingParentId ?? '',
    preferredChannel: family.preferredChannel ?? '',
    preferredLanguage: family.preferredLanguage ?? '',
    messagingConsent: family.messagingConsent,
    feePolicyAccepted: family.feePolicyAcceptedAt !== null,
    custodyOrder: family.custodyOrder,
    custodyNotes: family.custodyNotes ?? '',
    notes: family.notes ?? '',
  })
  formOpen.value = true
}

const billingOptions = computed(() => [
  { label: 'Every guardian in the family', value: '' },
  ...(detail.value?.parents ?? []).map((p) => ({
    label: `${p.title ? `${p.title} ` : ''}${p.firstName} ${p.lastName}`,
    value: p.id,
  })),
])

async function submitForm() {
  formBusy.value = true
  formError.value = null
  try {
    const body = {
      name: form.name,
      address: form.address,
      preferredChannel: (form.preferredChannel || null) as FamilyChannel | null,
      preferredLanguage: form.preferredLanguage,
      messagingConsent: form.messagingConsent,
      custodyOrder: form.custodyOrder,
      custodyNotes: form.custodyNotes,
      notes: form.notes,
    }
    if (editingId.value) {
      const existing = detail.value
      const wasAccepted = existing?.feePolicyAcceptedAt !== null
      await familiesApi.update(editingId.value, {
        ...body,
        billingParentId: form.billingParentId || null,
        // Only send a change, so the acceptance date is kept as recorded.
        ...(form.feePolicyAccepted !== wasAccepted
          ? { feePolicyAccepted: form.feePolicyAccepted }
          : {}),
      })
      await openDetail(editingId.value)
    } else {
      const created = await familiesApi.create({
        ...body,
        ...(form.feePolicyAccepted ? { feePolicyAccepted: true } : {}),
      })
      await openDetail(created.id)
    }
    formOpen.value = false
    await refresh()
  } catch (e) {
    formError.value = formatApiError(e)
  } finally {
    formBusy.value = false
  }
}

// --- Detail -----------------------------------------------------------------
const detail = ref<FamilyDetail | null>(null)
const detailIsFamily = computed(() =>
  detail.value ? isFamilyHousehold(detail.value.students.map((st) => st.status)) : false,
)
const detailOpen = ref(false)
const detailError = ref<string | null>(null)
const detailNotice = ref<string | null>(null)

async function openDetail(id: string) {
  detailError.value = null
  detailNotice.value = null
  try {
    detail.value = await familiesApi.get(id)
    detailOpen.value = true
  } catch (e) {
    error.value = formatApiError(e)
  }
}

async function removeMember(kind: 'student' | 'parent', memberId: string, name: string) {
  if (!detail.value) return
  if (!confirm(`Remove ${name} from ${detail.value.name}? Their record is kept.`)) return
  detailError.value = null
  try {
    detail.value = await familiesApi.removeMember(detail.value.id, kind, memberId)
    await refresh()
  } catch (e) {
    detailError.value = formatApiError(e)
  }
}

async function archive() {
  if (!detail.value) return
  if (!confirm(`Archive ${detail.value.name}? Its pupils and guardians are kept but leave the family.`)) return
  try {
    await familiesApi.archive(detail.value.id)
    detailOpen.value = false
    await refresh()
  } catch (e) {
    detailError.value = formatApiError(e)
  }
}

// --- Add member -------------------------------------------------------------
const memberKind = ref<'student' | 'parent'>('student')
const memberSearch = ref('')
const memberResults = ref<Array<Student | Parent>>([])
const memberBusy = ref(false)

async function searchMembers() {
  detailError.value = null
  try {
    const params = { search: memberSearch.value || undefined, perPage: 10 }
    const page =
      memberKind.value === 'student'
        ? await peopleApi.listStudents(params)
        : await peopleApi.listParents(params)
    memberResults.value = page.data
  } catch (e) {
    detailError.value = formatApiError(e)
  }
}

function memberLabel(person: Student | Parent): string {
  const base = `${person.firstName} ${person.lastName}`
  if ('admissionNumber' in person) return `${base} · ${person.admissionNumber}`
  return person.phone ? `${base} · ${formatPhone(person.phone)}` : base
}

async function addMember(person: Student | Parent) {
  if (!detail.value) return
  memberBusy.value = true
  detailError.value = null
  detailNotice.value = null
  try {
    const result = await familiesApi.addMember(detail.value.id, {
      kind: memberKind.value,
      id: person.id,
    })
    detail.value = result.family
    const parts: string[] = []
    if (result.added.students) parts.push(`${result.added.students} pupil`)
    if (result.added.parents) parts.push(`${result.added.parents} guardian(s)`)
    detailNotice.value = parts.length
      ? `Added ${parts.join(' and ')}.`
      : 'Already in this family.'
    memberResults.value = []
    memberSearch.value = ''
    await refresh()
  } catch (e) {
    detailError.value = formatApiError(e)
  } finally {
    memberBusy.value = false
  }
}

watch(memberKind, () => {
  memberResults.value = []
})

onMounted(async () => {
  await refresh()
  const open = route.query.open
  if (typeof open === 'string' && open) await openDetail(open)
})
</script>

<template>
  <div class="space-y-6">
    <VcsPageHeader
      title="Families"
      :description="showOneChild
        ? `${total} household${total === 1 ? '' : 's'}. A household becomes a family once two or more of its children are registered.`
        : `${total} famil${total === 1 ? 'y' : 'ies'}. A family is a parent with two or more children at the school, billed together on one combined bill.`"
    >
      <template v-if="canManage" #actions>
        <VcsButton @click="openCreate">New family</VcsButton>
      </template>
    </VcsPageHeader>

    <form class="flex max-w-md gap-2" @submit.prevent="refresh">
      <div class="flex-1">
        <VcsInput v-model="search" label="Search" placeholder="Family name or FAM number" />
      </div>
      <VcsButton type="submit" variant="secondary" class="self-end">Search</VcsButton>
    </form>
    <label class="flex items-center gap-2 text-body-sm text-text-primary">
      <input v-model="showOneChild" type="checkbox" class="h-4 w-4 accent-brand-primary">
      Show one-child households too
    </label>

    <div
      v-if="error"
      class="flex flex-wrap items-center justify-between gap-3 rounded-md bg-danger/10 p-4 text-body-sm text-danger"
    >
      <span>{{ error }}</span>
      <VcsButton size="sm" variant="ghost" @click="refresh">Retry</VcsButton>
    </div>

    <VcsCard v-if="loading" flush>
      <div class="p-6">
        <VcsLoadingState variant="rows" :count="4" label="Loading families" />
      </div>
    </VcsCard>
    <VcsCard v-else-if="items.length === 0" flush>
      <VcsEmptyState
        :title="showOneChild ? 'No households yet' : 'No families yet'"
        :description="showOneChild
          ? 'Create a household, then add its pupils. Their guardians are added with them.'
          : 'A household shows here once two or more of its children are registered. Tick “Show one-child households too” to add a sibling to one.'"
      />
    </VcsCard>
    <VcsTable v-else>
      <template #caption>Families</template>
      <template #header>
        <tr>
          <th scope="col">Family no.</th>
          <th scope="col">Name</th>
          <th scope="col">Pupils</th>
          <th scope="col">Guardians</th>
          <th scope="col">Contact by</th>
          <th scope="col" class="text-right">Actions</th>
        </tr>
      </template>
      <tr v-for="family in items" :key="family.id">
        <td class="text-text-secondary">{{ family.isFamily ? family.familyNumber : '—' }}</td>
        <td class="font-medium text-text-primary">
          {{ family.name }}
          <span v-if="!family.isFamily" class="ml-1 text-caption font-normal text-text-muted">
            {{ family.studentCount === 0 ? 'No pupils yet' : 'Not a family yet' }}
          </span>
        </td>
        <td class="text-text-secondary">{{ family.studentCount }}</td>
        <td class="text-text-secondary">{{ family.parentCount }}</td>
        <td class="text-text-secondary">
          {{ family.preferredChannel ? channelLabel[family.preferredChannel] : '—' }}
        </td>
        <td class="text-right">
          <VcsButton size="sm" variant="ghost" @click="openDetail(family.id)">Open</VcsButton>
        </td>
      </tr>
    </VcsTable>

    <!-- Detail -->
    <VcsModal
      :open="detailOpen && detail !== null"
      :title="detail ? (detailIsFamily ? `${detail.name} · ${detail.familyNumber}` : `${detail.name} · household`) : 'Family'"
      size="lg"
      @close="detailOpen = false"
    >
      <div v-if="detail" class="space-y-6">
        <p v-if="detailError" class="rounded-md bg-danger/10 p-3 text-body-sm text-danger">{{ detailError }}</p>
        <p v-if="detailNotice" class="rounded-md bg-success/10 p-3 text-body-sm text-success">{{ detailNotice }}</p>
        <p v-if="!detailIsFamily" class="rounded-md bg-surface-muted p-3 text-body-sm text-text-secondary">
          Only one child here is registered at the school, so this is not a family yet. It becomes one, with its family number on the bill, when a sibling is added.
        </p>

        <dl class="grid gap-x-6 gap-y-4 sm:grid-cols-2">
          <div>
            <dt class="text-caption uppercase tracking-wide text-text-muted">Address</dt>
            <dd class="mt-1 text-body-sm text-text-primary">{{ detail.address || '—' }}</dd>
          </div>
          <div>
            <dt class="text-caption uppercase tracking-wide text-text-muted">Bill goes to</dt>
            <dd class="mt-1 text-body-sm text-text-primary">
              {{
                billingOptions.find((o) => o.value === (detail?.billingParentId ?? ''))?.label ??
                  'Every guardian in the family'
              }}
            </dd>
          </div>
          <div>
            <dt class="text-caption uppercase tracking-wide text-text-muted">Contact by</dt>
            <dd class="mt-1 text-body-sm text-text-primary">
              {{ detail.preferredChannel ? channelLabel[detail.preferredChannel] : '—' }}
              <span v-if="detail.preferredLanguage"> · {{ detail.preferredLanguage }}</span>
            </dd>
          </div>
          <div>
            <dt class="text-caption uppercase tracking-wide text-text-muted">Consents</dt>
            <dd class="mt-1 text-body-sm text-text-primary">
              Messages: {{ detail.messagingConsent ? 'Yes' : 'No' }} · Fee policy:
              {{ detail.feePolicyAcceptedAt ? `accepted ${localDate(detail.feePolicyAcceptedAt)}` : 'not accepted' }}
            </dd>
          </div>
          <div v-if="detail.custodyOrder" class="sm:col-span-2">
            <dt class="text-caption uppercase tracking-wide text-danger">Court order or custody arrangement</dt>
            <dd class="mt-1 whitespace-pre-line text-body-sm text-text-primary">{{ detail.custodyNotes || 'See the file copy.' }}</dd>
          </div>
        </dl>

        <section>
          <h3 class="mb-2 text-h6 text-text-primary">Pupils ({{ detail.students.length }})</h3>
          <p v-if="detail.students.length === 0" class="text-body-sm text-text-muted">No pupils yet.</p>
          <ul v-else class="divide-y divide-border-default">
            <li v-for="student in detail.students" :key="student.id" class="flex items-center justify-between gap-3 py-2">
              <NuxtLink :to="`/students/${student.id}`" class="text-body-sm text-brand-primary hover:underline">
                {{ student.firstName }} {{ student.lastName }}
                <span class="text-text-secondary">· {{ student.admissionNumber }}<span v-if="student.className"> · {{ student.className }}</span></span>
              </NuxtLink>
              <VcsButton
                v-if="canManage"
                size="sm"
                variant="ghost"
                @click="removeMember('student', student.id, `${student.firstName} ${student.lastName}`)"
              >
                Remove
              </VcsButton>
            </li>
          </ul>
        </section>

        <section>
          <h3 class="mb-2 text-h6 text-text-primary">Guardians ({{ detail.parents.length }})</h3>
          <p v-if="detail.parents.length === 0" class="text-body-sm text-text-muted">No guardians yet.</p>
          <ul v-else class="divide-y divide-border-default">
            <li v-for="parent in detail.parents" :key="parent.id" class="flex flex-wrap items-center justify-between gap-3 py-2">
              <div class="text-body-sm">
                <p class="font-medium text-text-primary">
                  {{ parent.title ? `${parent.title} ` : '' }}{{ parent.firstName }} {{ parent.lastName }}
                  <VcsBadge v-if="parent.isStaff" class="ml-1">Staff</VcsBadge>
                </p>
                <p class="text-text-secondary">
                  {{ parent.phone ? formatPhone(parent.phone) : 'No phone' }}
                  <span v-if="parent.whatsappPhone"> · WhatsApp {{ formatPhone(parent.whatsappPhone) }}</span>
                  · {{ parent.hasAccount ? 'Has a portal login' : 'No portal login yet' }}
                </p>
              </div>
              <VcsButton
                v-if="canManage"
                size="sm"
                variant="ghost"
                @click="removeMember('parent', parent.id, `${parent.firstName} ${parent.lastName}`)"
              >
                Remove
              </VcsButton>
            </li>
          </ul>
        </section>

        <section v-if="canManage" class="rounded-md border border-border-default p-4">
          <h3 class="mb-3 text-h6 text-text-primary">Add to this family</h3>
          <form class="grid gap-3 sm:grid-cols-[10rem_1fr_auto]" @submit.prevent="searchMembers">
            <VcsSelect
              v-model="memberKind"
              label="Who"
              :options="[
                { label: 'Pupil', value: 'student' },
                { label: 'Guardian', value: 'parent' },
              ]"
            />
            <VcsInput v-model="memberSearch" label="Search by name" />
            <VcsButton type="submit" variant="secondary" class="self-end">Search</VcsButton>
          </form>
          <p v-if="memberKind === 'student'" class="mt-2 text-caption text-text-muted">
            Adding a pupil also adds their linked guardians who have no family yet.
          </p>
          <ul v-if="memberResults.length" class="mt-3 divide-y divide-border-default">
            <li v-for="person in memberResults" :key="person.id" class="flex items-center justify-between gap-3 py-2">
              <span class="text-body-sm text-text-primary">{{ memberLabel(person) }}</span>
              <span v-if="person.familyId === detail.id" class="text-caption text-text-muted">In this family</span>
              <span v-else-if="person.familyId" class="text-caption text-text-muted">In another family</span>
              <VcsButton v-else size="sm" :loading="memberBusy" @click="addMember(person)">Add</VcsButton>
            </li>
          </ul>
        </section>
      </div>
      <template #footer>
        <VcsButton v-if="canManage && detail" variant="danger" @click="archive">Archive</VcsButton>
        <VcsButton v-if="canManage && detail" variant="secondary" @click="openEdit(detail)">Edit details</VcsButton>
        <VcsButton v-if="canSeeBill && detail" variant="secondary" :to="`/family-bill/${detail.id}`">View bill</VcsButton>
        <VcsButton @click="detailOpen = false">Close</VcsButton>
      </template>
    </VcsModal>

    <!-- Create / edit -->
    <VcsModal
      :open="formOpen"
      :title="editingId ? 'Edit family' : 'New family'"
      size="lg"
      @close="formOpen = false"
    >
      <form class="space-y-4" @submit.prevent="submitForm">
        <p v-if="formError" class="rounded-md bg-danger/10 p-3 text-body-sm text-danger">{{ formError }}</p>
        <VcsInput v-model="form.name" label="Family name" placeholder="The Okafor family" required :maxlength="150" />
        <VcsInput v-model="form.address" label="Home address" :maxlength="2000" />
        <div class="grid gap-4 sm:grid-cols-3">
          <VcsSelect v-if="editingId" v-model="form.billingParentId" label="Bill goes to" :options="billingOptions" />
          <VcsSelect v-model="form.preferredChannel" label="Contact by" :options="channelOptions" />
          <VcsInput v-model="form.preferredLanguage" label="Message language" placeholder="English" :maxlength="50" />
        </div>
        <p v-if="!editingId" class="text-caption text-text-muted">
          Choose who receives the bill after adding the family’s guardians. Until then every guardian receives it.
        </p>
        <fieldset class="space-y-2">
          <legend class="text-body-sm font-semibold text-text-primary">Consents</legend>
          <label class="flex items-center gap-2 text-body-sm text-text-primary">
            <input v-model="form.messagingConsent" type="checkbox" class="h-4 w-4 accent-brand-primary">
            Agrees to receive school messages by SMS and WhatsApp
          </label>
          <label class="flex items-center gap-2 text-body-sm text-text-primary">
            <input v-model="form.feePolicyAccepted" type="checkbox" class="h-4 w-4 accent-brand-primary">
            Accepted the fee policy, including carry-forward of unpaid balances
          </label>
          <label class="flex items-center gap-2 text-body-sm text-text-primary">
            <input v-model="form.custodyOrder" type="checkbox" class="h-4 w-4 accent-brand-primary">
            There is a court order or custody arrangement the school must follow
          </label>
        </fieldset>
        <VcsInput v-if="form.custodyOrder" v-model="form.custodyNotes" label="Custody details" :maxlength="2000" />
        <VcsInput v-model="form.notes" label="Notes" :maxlength="2000" />
      </form>
      <template #footer>
        <VcsButton variant="secondary" @click="formOpen = false">Cancel</VcsButton>
        <VcsButton :loading="formBusy" @click="submitForm">Save</VcsButton>
      </template>
    </VcsModal>
  </div>
</template>
