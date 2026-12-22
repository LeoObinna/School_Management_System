<script setup lang="ts">
import { accountContact } from '~/utils/contact'
import { useAuthStore } from '~/stores/auth'
import { peopleApi } from '~/services/people'
import { usersApi } from '~/services/users'
import { academicsApi } from '~/services/academics'
import { usePaginated } from '~/composables/usePaginated'
import { formatApiError } from '~/utils/errors'
import type {
  Gender,
  Parent,
  SchoolClass,
  Student,
  StudentEnrollmentDetail,
  StudentParentDetail,
  StudentStatus,
  UserListItem,
} from '~/shared/types'

definePageMeta({ layout: 'staff', permissions: ['students.view'] })

const auth = useAuthStore()
const canCreate = computed(() => auth.can('students.create'))
const canImport = computed(() => auth.can('imports.manage'))
const canUpdate = computed(() => auth.can('students.update'))
const canDelete = computed(() => auth.can('students.delete'))
const canLinkParents = computed(() => auth.can('parents.link_children'))
const canLinkAccount = computed(() => auth.can('users.view'))

/** Students need a linked login account for the student portal. */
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

const page = usePaginated<Student>(peopleApi.listStudents)
const { items, total, loading, error, load } = page
const statusFilter = ref('')
const classFilter = ref('')

const classes = ref<SchoolClass[]>([])

const studentStatusOptions = [
  { label: 'Applicant', value: 'applicant' },
  { label: 'Admitted', value: 'admitted' },
  { label: 'Enrolled', value: 'enrolled' },
  { label: 'Active', value: 'active' },
  { label: 'Graduated', value: 'graduated' },
  { label: 'Transferred', value: 'transferred' },
  { label: 'Withdrawn', value: 'withdrawn' },
  { label: 'Archived', value: 'archived' },
]
const statusFilterOptions = [
  { label: 'All statuses', value: '' },
  ...studentStatusOptions,
]
const genderOptions = [
  { label: '—', value: '' },
  { label: 'Male', value: 'male' },
  { label: 'Female', value: 'female' },
  { label: 'Other', value: 'other' },
]
const classFilterOptions = computed(() => [
  { label: 'All classes', value: '' },
  ...classes.value.map((klass) => ({ label: klass.name, value: klass.id })),
])
const currentClassOptions = computed(() => [
  { label: '—', value: '' },
  ...classes.value.map((klass) => ({ label: klass.name, value: klass.id })),
])

const modalOpen = ref(false)
const editing = ref<Student | null>(null)
const saving = ref(false)
const formError = ref<string | null>(null)
const form = reactive({
  admissionNumber: '',
  firstName: '',
  lastName: '',
  otherNames: '',
  gender: '',
  dateOfBirth: '',
  status: 'applicant',
  currentClassId: '',
  enrolledAt: '',
  userId: '',
})

async function refresh() {
  await load({
    perPage: 100,
    ...(statusFilter.value ? { status: statusFilter.value } : {}),
    ...(classFilter.value ? { currentClassId: classFilter.value } : {}),
  })
}

function openCreate() {
  editing.value = null
  formError.value = null
  Object.assign(form, {
    admissionNumber: '',
    firstName: '',
    lastName: '',
    otherNames: '',
    gender: '',
    dateOfBirth: '',
    status: 'applicant',
    currentClassId: '',
    enrolledAt: '',
    userId: '',
  })
  void loadAccountOptions()
  modalOpen.value = true
}

function openEdit(student: Student) {
  editing.value = student
  formError.value = null
  Object.assign(form, {
    admissionNumber: student.admissionNumber,
    firstName: student.firstName,
    lastName: student.lastName,
    otherNames: student.otherNames ?? '',
    gender: student.gender ?? '',
    dateOfBirth: student.dateOfBirth ?? '',
    status: student.status,
    currentClassId: student.currentClassId ?? '',
    enrolledAt: student.enrolledAt ?? '',
    userId: student.userId ?? '',
  })
  void loadAccountOptions()
  modalOpen.value = true
}

async function submit() {
  saving.value = true
  formError.value = null
  try {
    const body = {
      admissionNumber: form.admissionNumber,
      firstName: form.firstName,
      lastName: form.lastName,
      status: form.status as StudentStatus,
      ...(form.otherNames ? { otherNames: form.otherNames } : {}),
      ...(form.gender ? { gender: form.gender as Gender } : {}),
      ...(form.dateOfBirth ? { dateOfBirth: form.dateOfBirth } : {}),
      ...(form.currentClassId ? { currentClassId: form.currentClassId } : {}),
      ...(form.enrolledAt ? { enrolledAt: form.enrolledAt } : {}),
      ...(form.userId
        ? { userId: form.userId }
        : editing.value
          ? { userId: null }
          : {}),
    }
    if (editing.value) {
      await peopleApi.updateStudent(editing.value.id, body)
    } else {
      await peopleApi.createStudent(body)
    }
    modalOpen.value = false
    await refresh()
  } catch (e) {
    formError.value = formatApiError(e)
  } finally {
    saving.value = false
  }
}

async function archive(student: Student) {
  if (!confirm(`Archive student ${student.admissionNumber}? Records are retained.`)) {
    return
  }
  try {
    await peopleApi.archiveStudent(student.id)
    if (selectedId.value === student.id) {
      selectedId.value = ''
      detailParents.value = []
      detailEnrollments.value = []
    }
    await refresh()
  } catch (e) {
    error.value = formatApiError(e)
  }
}

// --- Detail: parents + enrollments ----------------------------------------
const selectedId = ref('')
const selectedStudent = computed(
  () => items.value.find((row) => row.id === selectedId.value) ?? null,
)
const detailParents = ref<StudentParentDetail[]>([])
const detailEnrollments = ref<StudentEnrollmentDetail[]>([])
const detailLoading = ref(false)
const parentCatalog = ref<Parent[]>([])

const linkParentId = ref('')
const linkRelationship = ref('Mother')
const linkPrimary = ref(true)
const linkEmergency = ref(true)

async function selectStudent(id: string) {
  selectedId.value = id
  detailLoading.value = true
  try {
    const [parentsRes, enrollmentsRes] = await Promise.all([
      peopleApi.listStudentParents(id),
      peopleApi.listStudentEnrollments(id),
    ])
    detailParents.value = parentsRes.data
    detailEnrollments.value = enrollmentsRes.data
  } catch (e) {
    error.value = formatApiError(e)
  } finally {
    detailLoading.value = false
  }
}

async function addParentLink() {
  if (!selectedId.value || !linkParentId.value) {
    return
  }
  try {
    await peopleApi.addStudentParent(selectedId.value, {
      parentId: linkParentId.value,
      relationship: linkRelationship.value,
      isPrimary: linkPrimary.value,
      isEmergencyContact: linkEmergency.value,
    })
    linkParentId.value = ''
    await selectStudent(selectedId.value)
  } catch (e) {
    error.value = formatApiError(e)
  }
}

async function removeParentLink(row: StudentParentDetail) {
  if (!selectedId.value) {
    return
  }
  if (!confirm(`Remove ${row.parent.firstName} ${row.parent.lastName}?`)) {
    return
  }
  try {
    await peopleApi.removeStudentParent(selectedId.value, row.parentId)
    await selectStudent(selectedId.value)
  } catch (e) {
    error.value = formatApiError(e)
  }
}

const availableParents = computed(() => {
  const linked = new Set(detailParents.value.map((p) => p.parentId))
  return parentCatalog.value.filter((p) => !linked.has(p.id))
})
const availableParentOptions = computed(() =>
  availableParents.value.map((parent) => ({
    label: `${parent.firstName} ${parent.lastName}`,
    value: parent.id,
  })),
)

onMounted(async () => {
  await refresh()
  if (auth.can('classes.view')) {
    try {
      classes.value = (await academicsApi.listClasses({ perPage: 100, isActive: true })).data
    } catch {
      /* optional */
    }
  }
  if (auth.can('parents.view')) {
    try {
      parentCatalog.value = (await peopleApi.listParents({ perPage: 100, isActive: true })).data
    } catch {
      /* optional */
    }
  }
})
</script>

<template>
  <div class="space-y-6">
    <VcsPageHeader
      title="Students"
      :description="`${total} student(s). Manage records, guardians, and enrollment history.`"
    >
      <template v-if="canCreate || canImport" #actions>
        <NuxtLink
          v-if="canImport"
          to="/manage/imports"
          class="inline-flex items-center rounded-md border border-border-default px-4 py-2 text-body-sm font-medium text-text-primary hover:bg-surface-subtle"
        >
          Import from spreadsheet
        </NuxtLink>
        <VcsButton v-if="canCreate" @click="openCreate">New student</VcsButton>
      </template>
    </VcsPageHeader>

    <div
      v-if="error"
      class="flex flex-wrap items-center justify-between gap-3 rounded-md bg-danger/10 p-4 text-body-sm text-danger"
    >
      <span>{{ error }}</span>
      <VcsButton size="sm" variant="ghost" @click="refresh">Retry</VcsButton>
    </div>

    <div class="grid gap-6 lg:grid-cols-2">
      <section class="space-y-4">
        <div class="grid gap-4 sm:grid-cols-2">
          <VcsSelect
            v-model="statusFilter"
            label="Status"
            :options="statusFilterOptions"
            @change="refresh"
          />
          <VcsSelect
            v-model="classFilter"
            label="Class"
            :options="classFilterOptions"
            @change="refresh"
          />
        </div>

        <VcsCard v-if="loading" flush>
          <div class="p-6">
            <VcsLoadingState variant="rows" :count="4" label="Loading students" />
          </div>
        </VcsCard>
        <VcsCard v-else-if="items.length === 0" flush>
          <VcsEmptyState
            title="No students"
            description="No student records match the selected filters."
          />
        </VcsCard>
        <VcsTable v-else>
          <template #caption>Students</template>
          <template #header>
            <tr>
              <th scope="col">Adm no.</th>
              <th scope="col">Name</th>
              <th scope="col">Status</th>
              <th scope="col" class="text-right">Actions</th>
            </tr>
          </template>
          <tr
            v-for="student in items"
            :key="student.id"
            class="cursor-pointer"
            :class="student.id === selectedId ? 'bg-brand-primary/10' : ''"
            @click="selectStudent(student.id)"
          >
            <td class="text-text-secondary">{{ student.admissionNumber }}</td>
            <td class="font-medium text-text-primary">
              {{ student.firstName }} {{ student.lastName }}
            </td>
            <td><VcsStatusBadge :status="student.status" /></td>
            <td class="text-right" @click.stop>
              <div class="flex justify-end gap-1 whitespace-nowrap">
                <VcsButton
                  size="sm"
                  variant="ghost"
                  :to="`/students/${student.id}`"
                  :aria-label="`View profile of ${student.firstName} ${student.lastName}`"
                >
                  Profile
                </VcsButton>
                <VcsButton
                  v-if="canUpdate"
                  size="sm"
                  variant="ghost"
                  :aria-label="`Edit ${student.firstName} ${student.lastName}`"
                  @click="openEdit(student)"
                >
                  Edit
                </VcsButton>
              </div>
            </td>
          </tr>
        </VcsTable>
      </section>

      <section class="space-y-4">
        <VcsCard v-if="!selectedId" flush>
          <VcsEmptyState
            title="Select a student"
            description="Choose a student to view guardians and enrollment history."
          />
        </VcsCard>
        <VcsCard v-else-if="detailLoading" flush>
          <div class="p-6">
            <VcsLoadingState variant="text" :count="4" label="Loading student details" />
          </div>
        </VcsCard>
        <template v-else>
          <VcsCard :title="`Guardians (${detailParents.length})`" flush>
            <ul class="divide-y divide-border-default text-body-sm">
              <li v-if="detailParents.length === 0" class="px-6 py-4 text-text-muted">
                No guardians linked.
              </li>
              <li
                v-for="row in detailParents"
                :key="row.parentId"
                class="flex items-start justify-between gap-4 px-6 py-4"
              >
                <div>
                  <p class="font-medium text-text-primary">
                    {{ row.parent.firstName }} {{ row.parent.lastName }}
                  </p>
                  <div class="mt-1 flex flex-wrap items-center gap-2 text-caption text-text-secondary">
                    <span>{{ row.relationship }}</span>
                    <VcsBadge v-if="row.isPrimary" tone="info">Primary</VcsBadge>
                    <VcsBadge v-if="row.isEmergencyContact" tone="warning">Emergency</VcsBadge>
                  </div>
                  <p class="mt-1 text-caption text-text-muted">
                    {{ row.parent.email || row.parent.phone || '—' }}
                  </p>
                </div>
                <VcsButton
                  v-if="canLinkParents"
                  size="sm"
                  variant="ghost"
                  @click="removeParentLink(row)"
                >
                  Remove
                </VcsButton>
              </li>
            </ul>
            <template v-if="canLinkParents" #footer>
              <form class="space-y-4" @submit.prevent="addParentLink">
                <div class="grid gap-4 sm:grid-cols-2">
                  <VcsSelect
                    v-model="linkParentId"
                    label="Parent"
                    :options="availableParentOptions"
                    placeholder="Select a parent"
                  />
                  <VcsInput v-model="linkRelationship" label="Relationship" />
                </div>
                <div class="flex flex-wrap items-center gap-4">
                  <label class="inline-flex items-center gap-2 text-body-sm text-text-secondary">
                    <input
                      v-model="linkPrimary"
                      type="checkbox"
                      class="h-4 w-4 accent-brand-primary"
                    >
                    Primary
                  </label>
                  <label class="inline-flex items-center gap-2 text-body-sm text-text-secondary">
                    <input
                      v-model="linkEmergency"
                      type="checkbox"
                      class="h-4 w-4 accent-brand-primary"
                    >
                    Emergency
                  </label>
                  <VcsButton type="submit" size="sm" :disabled="!linkParentId">
                    Link
                  </VcsButton>
                </div>
              </form>
            </template>
          </VcsCard>

          <VcsCard title="Enrollment history" flush>
            <ul class="divide-y divide-border-default text-body-sm">
              <li v-if="detailEnrollments.length === 0" class="px-6 py-4 text-text-muted">
                No enrollments.
              </li>
              <li v-for="row in detailEnrollments" :key="row.id" class="px-6 py-4">
                <p class="font-medium text-text-primary">
                  {{ row.className }}<span v-if="row.sectionName"> / {{ row.sectionName }}</span>
                </p>
                <p class="mt-1 text-caption text-text-secondary">
                  {{ row.sessionName }}<span v-if="row.termName"> · {{ row.termName }}</span>
                  · {{ row.enrollmentDate }} · {{ row.status }}
                </p>
              </li>
            </ul>
          </VcsCard>

          <!-- Archiving lives here, not on every list row, so the
               destructive action is deliberate and never the loudest
               thing on the page. -->
          <VcsCard v-if="canDelete && selectedStudent && selectedStudent.status !== 'archived'">
            <div class="flex flex-wrap items-center justify-between gap-3">
              <div class="min-w-0">
                <p class="text-body-sm font-medium text-text-primary">Archive this student</p>
                <p class="mt-0.5 text-caption text-text-muted">
                  Removes {{ selectedStudent.admissionNumber }} from active lists. Records are retained.
                </p>
              </div>
              <VcsButton size="sm" variant="danger" @click="archive(selectedStudent)">
                Archive
              </VcsButton>
            </div>
          </VcsCard>
        </template>
      </section>
    </div>

    <VcsModal
      :open="modalOpen"
      :title="editing ? 'Edit student' : 'New student'"
      size="lg"
      @close="modalOpen = false"
    >
      <form class="space-y-4" @submit.prevent="submit">
        <p v-if="formError" class="rounded-md bg-danger/10 p-3 text-body-sm text-danger">
          {{ formError }}
        </p>
        <div class="grid gap-4 sm:grid-cols-2">
          <VcsInput
            v-model="form.admissionNumber"
            label="Admission number"
            required
            :maxlength="50"
          />
          <VcsSelect v-model="form.status" label="Status" :options="studentStatusOptions" />
        </div>
        <div class="grid gap-4 sm:grid-cols-3">
          <VcsInput v-model="form.firstName" label="First name" required :maxlength="150" />
          <VcsInput v-model="form.lastName" label="Last name" required :maxlength="150" />
          <VcsInput v-model="form.otherNames" label="Other names" :maxlength="150" />
        </div>
        <div class="grid gap-4 sm:grid-cols-3">
          <VcsSelect v-model="form.gender" label="Gender" :options="genderOptions" />
          <VcsInput v-model="form.dateOfBirth" label="Date of birth" type="date" />
          <VcsInput v-model="form.enrolledAt" label="Enrolled at" type="date" />
        </div>
        <VcsSelect
          v-model="form.currentClassId"
          label="Current class"
          :options="currentClassOptions"
        />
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
