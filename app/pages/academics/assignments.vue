<script setup lang="ts">
import { academicsApi, type TeacherLookup } from '~/services/academics'
import { formatApiError } from '~/utils/errors'
import type {
  AcademicSession,
  ClassSubjectDetail,
  SchoolClass,
  Section,
  Subject,
  TeacherClassAssignmentDetail,
  TeacherSubjectDetail,
} from '~/shared/types'

definePageMeta({ layout: 'staff', public: false, permissions: ['teacher_assignments.manage'] })

const loading = ref(false)
const loadError = ref<string | null>(null)

const sessions = ref<AcademicSession[]>([])
const sessionId = ref('')
const teachers = ref<TeacherLookup[]>([])
const classes = ref<SchoolClass[]>([])
const assignments = ref<TeacherClassAssignmentDetail[]>([])
const subjectCatalog = ref<Subject[]>([])

async function loadBaseData() {
  loading.value = true
  loadError.value = null
  try {
    const [sessionPage, teacherRes, classPage, subjectPage] =
      await Promise.all([
        academicsApi.listSessions({ perPage: 100 }),
        academicsApi.listTeachers(),
        academicsApi.listClasses({ perPage: 100, isActive: true }),
        academicsApi.listSubjects({ perPage: 100, isActive: true }),
      ])
    sessions.value = sessionPage.data
    teachers.value = teacherRes.data
    classes.value = classPage.data
    subjectCatalog.value = subjectPage.data
    sessionId.value =
      sessions.value.find((s) => s.isCurrent)?.id ??
      sessions.value[0]?.id ??
      ''
    await loadAssignments()
  } catch (e) {
    loadError.value = formatApiError(e)
  } finally {
    loading.value = false
  }
}

async function loadAssignments() {
  if (!sessionId.value) {
    assignments.value = []
    return
  }
  try {
    const res = await academicsApi.listAssignments({
      sessionId: sessionId.value,
      perPage: 100,
    })
    assignments.value = res.data
  } catch (e) {
    loadError.value = formatApiError(e)
  }
}

// --- Teacher subject capabilities -----------------------------------------
const capabilityTeacherId = ref('')
const teacherSubjects = ref<TeacherSubjectDetail[]>([])
const capabilityLoading = ref(false)
const newCapabilitySubjectId = ref('')

async function loadTeacherSubjects() {
  if (!capabilityTeacherId.value) {
    teacherSubjects.value = []
    return
  }
  capabilityLoading.value = true
  try {
    const res = await academicsApi.listTeacherSubjects(
      capabilityTeacherId.value,
    )
    teacherSubjects.value = res.data
  } catch (e) {
    loadError.value = formatApiError(e)
  } finally {
    capabilityLoading.value = false
  }
}

watch(capabilityTeacherId, loadTeacherSubjects)

async function addCapability() {
  if (!capabilityTeacherId.value || !newCapabilitySubjectId.value) {
    return
  }
  try {
    await academicsApi.addTeacherSubject({
      teacherId: capabilityTeacherId.value,
      subjectId: newCapabilitySubjectId.value,
    })
    newCapabilitySubjectId.value = ''
    await loadTeacherSubjects()
  } catch (e) {
    loadError.value = formatApiError(e)
  }
}

async function removeCapability(row: TeacherSubjectDetail) {
  if (!confirm(`Remove "${row.subject.name}" from this teacher?`)) {
    return
  }
  try {
    await academicsApi.removeTeacherSubject(
      row.teacherId,
      row.subjectId,
    )
    await loadTeacherSubjects()
  } catch (e) {
    loadError.value = formatApiError(e)
  }
}

const availableCapabilitySubjects = computed(() => {
  const linkedIds = new Set(teacherSubjects.value.map((t) => t.subjectId))
  return subjectCatalog.value.filter((s) => !linkedIds.has(s.id))
})

// --- Assignment create modal ----------------------------------------------
const modalOpen = ref(false)
const saving = ref(false)
const formError = ref<string | null>(null)
const classSections = ref<Section[]>([])
const offeredSubjects = ref<ClassSubjectDetail[]>([])

const form = reactive({
  teacherId: '',
  classId: '',
  sectionId: '',
  subjectId: '',
  isPrimaryTeacher: false,
})

function openCreate() {
  formError.value = null
  classSections.value = []
  offeredSubjects.value = []
  Object.assign(form, {
    teacherId: teachers.value[0]?.id ?? '',
    classId: '',
    sectionId: '',
    subjectId: '',
    isPrimaryTeacher: false,
  })
  modalOpen.value = true
}

watch(
  () => form.classId,
  async (classId) => {
    form.sectionId = ''
    form.subjectId = ''
    classSections.value = []
    offeredSubjects.value = []
    if (!classId) {
      return
    }
    try {
      const detail = await academicsApi.getClass(classId)
      classSections.value = detail.sections
      offeredSubjects.value = detail.subjects
    } catch (e) {
      formError.value = formatApiError(e)
    }
  },
)

async function submit() {
  saving.value = true
  formError.value = null
  try {
    await academicsApi.createAssignment({
      teacherId: form.teacherId,
      classId: form.classId,
      subjectId: form.subjectId,
      sessionId: sessionId.value,
      ...(form.sectionId ? { sectionId: form.sectionId } : {}),
      isPrimaryTeacher: form.isPrimaryTeacher,
    })
    modalOpen.value = false
    await loadAssignments()
  } catch (e) {
    formError.value = formatApiError(e)
  } finally {
    saving.value = false
  }
}

async function removeAssignment(row: TeacherClassAssignmentDetail) {
  if (
    !confirm(
      `Remove assignment: ${row.teacherName} — ${row.subjectName} (${row.className}${row.sectionName ? ' / ' + row.sectionName : ''})?`,
    )
  ) {
    return
  }
  try {
    await academicsApi.removeAssignment(row.id)
    await loadAssignments()
  } catch (e) {
    loadError.value = formatApiError(e)
  }
}

onMounted(loadBaseData)
</script>

<template>
  <div class="space-y-6">
    <VcsPageHeader title="Teacher assignments">
      <template #actions>
        <VcsButton @click="openCreate">New assignment</VcsButton>
      </template>
    </VcsPageHeader>

    <div
      v-if="loadError"
      class="flex flex-wrap items-center justify-between gap-3 rounded-md bg-danger/10 p-4 text-body-sm text-danger"
    >
      <span>{{ loadError }}</span>
      <VcsButton size="sm" variant="ghost" @click="loadBaseData">Retry</VcsButton>
    </div>

    <!-- Teacher capabilities -->
    <VcsCard title="Teacher subjects">
      <div class="flex flex-wrap items-end gap-3">
        <VcsSelect
          v-model="capabilityTeacherId"
          label="Teacher"
          placeholder="Select a teacher"
          :options="
            teachers.map((teacher) => ({
              label: `${teacher.name} (${teacher.staffNumber})`,
              value: teacher.id,
            }))
          "
          class="w-full sm:w-64"
        />
        <form class="flex flex-wrap items-end gap-2" @submit.prevent="addCapability">
          <VcsSelect
            v-model="newCapabilitySubjectId"
            label="Add subject"
            placeholder="Select a subject"
            :disabled="!capabilityTeacherId"
            :options="
              availableCapabilitySubjects.map((subject) => ({
                label: subject.name,
                value: subject.id,
              }))
            "
            class="w-full sm:w-56"
          />
          <VcsButton
            type="submit"
            :disabled="!capabilityTeacherId || !newCapabilitySubjectId"
          >
            Add
          </VcsButton>
        </form>
      </div>

      <div v-if="capabilityTeacherId" class="mt-4">
        <p v-if="capabilityLoading" class="text-body-sm text-text-muted">Loading…</p>
        <p v-else-if="teacherSubjects.length === 0" class="text-body-sm text-text-muted">
          This teacher has no subjects yet.
        </p>
        <ul v-else class="flex flex-wrap gap-2">
          <li
            v-for="row in teacherSubjects"
            :key="row.subjectId"
            class="inline-flex items-center gap-2 rounded-full bg-brand-primary/10 px-3 py-1 text-body-sm text-brand-primary"
          >
            {{ row.subject.name }}
            <button
              type="button"
              aria-label="Remove subject"
              class="text-brand-primary hover:text-danger"
              @click="removeCapability(row)"
            >✕</button>
          </li>
        </ul>
      </div>
    </VcsCard>

    <!-- Assignments for session -->
    <div class="space-y-4">
      <div class="flex flex-wrap items-end justify-between gap-3">
        <h2 class="text-h5 text-text-primary">Assignments</h2>
        <VcsSelect
          v-model="sessionId"
          label="Session"
          :options="sessions.map((session) => ({ label: session.name, value: session.id }))"
          class="w-full sm:w-56"
          @change="loadAssignments"
        />
      </div>

      <VcsCard v-if="loading" flush>
        <div class="p-6">
          <VcsLoadingState variant="rows" :count="3" label="Loading assignments" />
        </div>
      </VcsCard>
      <VcsCard v-else-if="assignments.length === 0" flush>
        <VcsEmptyState title="No assignments for this session." />
      </VcsCard>
      <VcsTable v-else>
        <template #caption>Teacher assignments</template>
        <template #header>
          <tr>
            <th scope="col">Teacher</th>
            <th scope="col">Class / section</th>
            <th scope="col">Subject</th>
            <th scope="col">Primary</th>
            <th scope="col" class="text-right"><span class="sr-only">Actions</span></th>
          </tr>
        </template>
        <tr v-for="row in assignments" :key="row.id">
          <td class="font-medium text-text-primary">{{ row.teacherName }}</td>
          <td class="text-text-secondary">
            {{ row.className }}<span v-if="row.sectionName"> / {{ row.sectionName }}</span>
          </td>
          <td class="text-text-secondary">{{ row.subjectName }}</td>
          <td>
            <VcsBadge v-if="row.isPrimaryTeacher" tone="success">Primary</VcsBadge>
          </td>
          <td class="text-right">
            <VcsButton size="sm" variant="danger" @click="removeAssignment(row)">
              Remove
            </VcsButton>
          </td>
        </tr>
      </VcsTable>
    </div>

    <!-- Create modal -->
    <VcsModal
      :open="modalOpen"
      title="New teacher assignment"
      @close="modalOpen = false"
    >
      <form class="space-y-4" @submit.prevent="submit">
        <p v-if="formError" class="rounded-md bg-danger/10 p-3 text-body-sm text-danger">
          {{ formError }}
        </p>
        <VcsSelect
          v-model="form.teacherId"
          label="Teacher"
          required
          placeholder="Select a teacher"
          :options="
            teachers.map((teacher) => ({
              label: `${teacher.name} (${teacher.staffNumber})`,
              value: teacher.id,
            }))
          "
        />
        <VcsSelect
          v-model="form.classId"
          label="Class"
          required
          placeholder="Select a class"
          :options="classes.map((klass) => ({ label: klass.name, value: klass.id }))"
        />
        <VcsSelect
          v-model="form.sectionId"
          label="Section"
          description="(optional — whole class if blank)"
          :options="[
            { label: 'Whole class', value: '' },
            ...classSections.map((section) => ({ label: section.name, value: section.id })),
          ]"
        />
        <VcsSelect
          v-model="form.subjectId"
          label="Subject"
          required
          placeholder="Select a subject offered by this class"
          :options="
            offeredSubjects.map((row) => ({
              label: row.subject.name,
              value: row.subjectId,
            }))
          "
        />
        <label class="inline-flex items-center gap-2 text-body-sm text-text-secondary">
          <input
            v-model="form.isPrimaryTeacher"
            type="checkbox"
            class="h-4 w-4 accent-brand-primary"
          >
          Primary teacher for this class/section
        </label>
      </form>
      <template #footer>
        <VcsButton variant="secondary" @click="modalOpen = false">Cancel</VcsButton>
        <VcsButton
          :loading="saving"
          :disabled="saving || !form.teacherId || !form.classId || !form.subjectId"
          @click="submit"
        >
          {{ saving ? 'Saving…' : 'Create assignment' }}
        </VcsButton>
      </template>
    </VcsModal>
  </div>
</template>
