<script setup lang="ts">
import { useAuthStore } from '~/stores/auth'
import { peopleApi } from '~/services/people'
import { academicsApi } from '~/services/academics'
import { formatApiError } from '~/utils/errors'
import type {
  AcademicSession,
  SchoolClass,
  Section,
  Student,
  StudentEnrollmentDetail,
  Term,
} from '~/shared/types'

definePageMeta({ layout: 'staff', permissions: ['enrollments.view'] })

const auth = useAuthStore()
const canCreate = computed(() => auth.can('enrollments.create'))
const canUpdate = computed(() => auth.can('enrollments.update'))

const loading = ref(false)
const loadError = ref<string | null>(null)
const rows = ref<StudentEnrollmentDetail[]>([])

const sessions = ref<AcademicSession[]>([])
const terms = ref<Term[]>([])
const classes = ref<SchoolClass[]>([])
const students = ref<Student[]>([])
const classSections = ref<Section[]>([])

const sessionFilter = ref('')
const classFilter = ref('')

const sessionOptions = computed(() =>
  sessions.value.map((session) => ({ label: session.name, value: session.id })),
)
const sessionFilterOptions = computed(() => [
  { label: 'All sessions', value: '' },
  ...sessionOptions.value,
])
const classOptions = computed(() =>
  classes.value.map((klass) => ({ label: klass.name, value: klass.id })),
)
const classFilterOptions = computed(() => [
  { label: 'All classes', value: '' },
  ...classOptions.value,
])
const studentOptions = computed(() =>
  students.value.map((student) => ({
    label: `${student.admissionNumber} — ${student.firstName} ${student.lastName}`,
    value: student.id,
  })),
)
const termOptions = computed(() => [
  { label: '—', value: '' },
  ...terms.value.map((term) => ({ label: term.name, value: term.id })),
])
const sectionOptions = computed(() => [
  { label: 'Whole class', value: '' },
  ...classSections.value.map((section) => ({
    label: section.name,
    value: section.id,
  })),
])

const modalOpen = ref(false)
const saving = ref(false)
const formError = ref<string | null>(null)
const form = reactive({
  studentId: '',
  sessionId: '',
  termId: '',
  classId: '',
  sectionId: '',
  rollNumber: '',
  enrollmentDate: '',
  status: 'active',
  notes: '',
})

async function loadLists() {
  loading.value = true
  loadError.value = null
  try {
    const [sessPage, studentsRes, classPage] = await Promise.all([
      academicsApi.listSessions({ perPage: 100 }),
      peopleApi.listStudents({ perPage: 100 }),
      academicsApi.listClasses({ perPage: 100, isActive: true }),
    ])
    sessions.value = sessPage.data
    students.value = studentsRes.data
    classes.value = classPage.data
    sessionFilter.value = sessions.value.find((s) => s.isCurrent)?.id ?? sessions.value[0]?.id ?? ''
    await loadEnrollments()
  } catch (e) {
    loadError.value = formatApiError(e)
  } finally {
    loading.value = false
  }
}

async function loadEnrollments() {
  if (!sessionFilter.value) {
    rows.value = []
    return
  }
  try {
    const res = await peopleApi.listEnrollments({
      sessionId: sessionFilter.value,
      ...(classFilter.value ? { classId: classFilter.value } : {}),
    })
    rows.value = res.data
  } catch (e) {
    loadError.value = formatApiError(e)
  }
}

function openCreate() {
  formError.value = null
  classSections.value = []
  Object.assign(form, {
    studentId: students.value[0]?.id ?? '',
    sessionId: sessionFilter.value || sessions.value[0]?.id || '',
    termId: '',
    classId: '',
    sectionId: '',
    rollNumber: '',
    enrollmentDate: new Date().toISOString().slice(0, 10),
    status: 'active',
    notes: '',
  })
  modalOpen.value = true
}

watch(
  () => form.sessionId,
  async (id) => {
    terms.value = []
    form.termId = ''
    if (!id) {
      return
    }
    try {
      const page = await academicsApi.listTerms({ sessionId: id, perPage: 50 })
      terms.value = page.data
    } catch {
      /* optional */
    }
  },
)

watch(
  () => form.classId,
  async (id) => {
    form.sectionId = ''
    classSections.value = []
    if (!id) {
      return
    }
    try {
      const detail = await academicsApi.getClass(id)
      classSections.value = detail.sections
    } catch {
      /* optional */
    }
  },
)

async function submit() {
  saving.value = true
  formError.value = null
  try {
    const body = {
      studentId: form.studentId,
      sessionId: form.sessionId,
      classId: form.classId,
      enrollmentDate: form.enrollmentDate,
      status: form.status as 'active' | 'completed' | 'promoted' | 'repeated' | 'withdrawn',
      ...(form.termId ? { termId: form.termId } : {}),
      ...(form.sectionId ? { sectionId: form.sectionId } : {}),
      ...(form.rollNumber ? { rollNumber: form.rollNumber } : {}),
      ...(form.notes ? { notes: form.notes } : {}),
    }
    await peopleApi.createEnrollment(body)
    modalOpen.value = false
    await loadEnrollments()
  } catch (e) {
    formError.value = formatApiError(e)
  } finally {
    saving.value = false
  }
}

async function remove(row: StudentEnrollmentDetail) {
  if (!confirm(`Remove enrollment for ${row.studentName} in ${row.className}?`)) {
    return
  }
  try {
    await peopleApi.removeEnrollment(row.id)
    await loadEnrollments()
  } catch (e) {
    loadError.value = formatApiError(e)
  }
}

onMounted(loadLists)
</script>

<template>
  <div class="space-y-6">
    <VcsPageHeader title="Enrollments">
      <template #actions>
        <VcsButton v-if="canCreate" @click="openCreate">
          New enrollment
        </VcsButton>
      </template>
    </VcsPageHeader>

    <div
      v-if="loadError"
      class="flex flex-wrap items-center gap-2 rounded-md bg-danger/10 p-3 text-body-sm text-danger"
    >
      <span>{{ loadError }}</span>
      <VcsButton variant="ghost" size="sm" @click="loadLists">
        Retry
      </VcsButton>
    </div>

    <VcsCard>
      <div class="flex flex-wrap items-end gap-4">
        <VcsSelect
          v-model="sessionFilter"
          label="Session"
          :options="sessionFilterOptions"
          class="w-full sm:w-56"
          @change="loadEnrollments"
        />
        <VcsSelect
          v-model="classFilter"
          label="Class"
          :options="classFilterOptions"
          class="w-full sm:w-56"
          @change="loadEnrollments"
        />
      </div>
    </VcsCard>

    <VcsLoadingState
      v-if="loading"
      variant="rows"
      :count="5"
      label="Loading enrollments"
    />
    <VcsCard v-else-if="rows.length === 0" flush>
      <VcsEmptyState title="No enrollments." />
    </VcsCard>
    <VcsTable v-else>
      <template #caption>Student enrollments</template>
      <template #header>
        <tr>
          <th scope="col">Student</th>
          <th scope="col">Class / section</th>
          <th scope="col">Session / term</th>
          <th scope="col">Date</th>
          <th scope="col">Status</th>
          <th v-if="canUpdate" scope="col" class="text-right">Actions</th>
        </tr>
      </template>
      <tr v-for="row in rows" :key="row.id">
        <td class="font-medium text-text-primary">{{ row.studentName }}</td>
        <td class="text-text-secondary">
          {{ row.className }}<span v-if="row.sectionName"> / {{ row.sectionName }}</span>
        </td>
        <td class="text-text-secondary">
          {{ row.sessionName }}<span v-if="row.termName"> · {{ row.termName }}</span>
        </td>
        <td class="text-text-secondary">{{ row.enrollmentDate }}</td>
        <td><VcsStatusBadge :status="row.status" /></td>
        <td v-if="canUpdate">
          <div class="flex justify-end">
            <VcsButton variant="danger" size="sm" @click="remove(row)">
              Remove
            </VcsButton>
          </div>
        </td>
      </tr>
    </VcsTable>

    <VcsModal
      :open="modalOpen"
      title="New enrollment"
      size="lg"
      @close="modalOpen = false"
    >
      <form class="space-y-4" @submit.prevent="submit">
        <p
          v-if="formError"
          class="rounded-md bg-danger/10 p-3 text-body-sm text-danger"
        >
          {{ formError }}
        </p>
        <div class="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <VcsSelect
            v-model="form.studentId"
            label="Student"
            :options="studentOptions"
            placeholder="Select a student"
            required
          />
          <VcsSelect
            v-model="form.sessionId"
            label="Academic session"
            :options="sessionOptions"
            placeholder="Select a session"
            required
          />
        </div>
        <div class="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <VcsSelect
            v-model="form.termId"
            label="Term"
            :options="termOptions"
          />
          <VcsSelect
            v-model="form.classId"
            label="Class"
            :options="classOptions"
            placeholder="Select a class"
            required
          />
        </div>
        <div class="grid grid-cols-1 gap-4 sm:grid-cols-3">
          <VcsSelect
            v-model="form.sectionId"
            label="Section"
            :options="sectionOptions"
          />
          <VcsInput
            v-model="form.rollNumber"
            label="Roll no."
            maxlength="50"
          />
          <VcsSelect
            v-model="form.status"
            label="Status"
            :options="[
              { label: 'Active', value: 'active' },
              { label: 'Completed', value: 'completed' },
              { label: 'Promoted', value: 'promoted' },
              { label: 'Repeated', value: 'repeated' },
              { label: 'Withdrawn', value: 'withdrawn' },
            ]"
          />
        </div>
        <VcsInput
          v-model="form.enrollmentDate"
          label="Enrollment date"
          type="date"
          required
        />
        <VcsInput v-model="form.notes" label="Notes" maxlength="500" />
      </form>
      <template #footer>
        <VcsButton variant="secondary" @click="modalOpen = false">
          Cancel
        </VcsButton>
        <VcsButton
          :disabled="saving || !form.studentId || !form.sessionId || !form.classId"
          :loading="saving"
          @click="submit"
        >
          {{ saving ? 'Saving…' : 'Create' }}
        </VcsButton>
      </template>
    </VcsModal>
  </div>
</template>
