<script setup lang="ts">
import { useAuthStore } from '~/stores/auth'
import { academicsApi } from '~/services/academics'
import { examsApi } from '~/services/exams'
import { formatApiError } from '~/utils/errors'
import { EXAM_STATUSES } from '~/shared/schemas'
import type {
  AcademicSession,
  AssessmentType,
  ExamDetail,
  ExamListItem,
  GradingScaleDetail,
  ReportCardDetail,
  ResultPublicationDetail,
  SchoolClass,
  Subject,
  Term,
} from '~/shared/types'

definePageMeta({ layout: 'staff', permissions: ['exams.view'] })

const auth = useAuthStore()
const isAdmin = computed(
  () => auth.can('exams.create') || auth.can('exam_results.approve'),
)
const canEnterScores = computed(() => auth.can('exam_results.enter'))
const canSubmit = computed(() => auth.can('exam_results.submit'))
const canApprove = computed(() => auth.can('exam_results.approve'))
const canPublish = computed(() => auth.can('exam_results.publish'))
const canGenerateReport = computed(() => auth.can('report_cards.generate'))

// --- Reference data --------------------------------------------------------
const loading = ref(false)
const loadError = ref<string | null>(null)
const sessions = ref<AcademicSession[]>([])
const terms = ref<Term[]>([])
const classes = ref<SchoolClass[]>([])
const subjects = ref<Subject[]>([])
const assessmentTypes = ref<AssessmentType[]>([])
const gradingScales = ref<GradingScaleDetail[]>([])
const exams = ref<ExamListItem[]>([])
const publications = ref<ResultPublicationDetail[]>([])

const filters = reactive({ sessionId: '', classId: '', status: '' })
const currentSessionId = ref('')
const firstTermId = ref('')

const sessionOptions = computed(() => [
  { label: 'All sessions', value: '' },
  ...sessions.value.map((s) => ({ label: s.name, value: s.id })),
])
const classOptions = computed(() => [
  { label: 'All classes', value: '' },
  ...classes.value.map((c) => ({ label: c.name, value: c.id })),
])
const statusFilterOptions = computed(() => [
  { label: 'All statuses', value: '' },
  ...EXAM_STATUSES.map((s) => ({
    label: s.charAt(0).toUpperCase() + s.slice(1),
    value: s,
  })),
])
const formClassOptions = computed(() =>
  classes.value.map((c) => ({ label: c.name, value: c.id })),
)
const formTermOptions = computed(() => [
  { label: 'No term', value: '' },
  ...terms.value.map((t) => ({ label: t.name, value: t.id })),
])
const formStatusOptions = computed(() =>
  EXAM_STATUSES.map((s) => ({ label: s, value: s })),
)
const subjectOptions = computed(() =>
  subjects.value.map((s) => ({ label: s.name, value: s.id })),
)

async function loadBase() {
  loading.value = true
  loadError.value = null
  try {
    const [sessPage, classPage, subjectPage, typesPage, scalesPage] =
      await Promise.all([
        academicsApi.listSessions({ perPage: 100 }),
        academicsApi.listClasses({ perPage: 100, isActive: true }),
        academicsApi.listSubjects({ perPage: 100, isActive: true }),
        examsApi.listAssessmentTypes({ perPage: 100 }),
        examsApi.listGradingScales({ perPage: 50 }),
      ])
    sessions.value = sessPage.data
    classes.value = classPage.data
    subjects.value = subjectPage.data
    assessmentTypes.value = typesPage.data
    gradingScales.value = scalesPage.data
    currentSessionId.value =
      sessions.value.find((s) => s.isCurrent)?.id ?? sessions.value[0]?.id ?? ''
    filters.sessionId = currentSessionId.value
    await loadTerms(currentSessionId.value)
    await loadExams()
    await loadPublications()
  } catch (e) {
    loadError.value = formatApiError(e)
  } finally {
    loading.value = false
  }
}

async function loadTerms(sessionId: string) {
  if (!sessionId) {
    terms.value = []
    firstTermId.value = ''
    return
  }
  const page = await academicsApi.listTerms({ sessionId, perPage: 50 })
  terms.value = page.data
  firstTermId.value =
    terms.value.find((t) => t.isCurrent)?.id ?? terms.value[0]?.id ?? ''
}

async function loadExams() {
  try {
    const res = await examsApi.listExams({
      sessionId: filters.sessionId || undefined,
      classId: filters.classId || undefined,
      status: (filters.status || undefined) as never,
    })
    exams.value = res.data
  } catch (e) {
    loadError.value = formatApiError(e)
  }
}

async function loadPublications() {
  if (!filters.sessionId || !firstTermId.value) {
    publications.value = []
    return
  }
  try {
    const res = await examsApi.listPublications({
      sessionId: filters.sessionId,
      termId: firstTermId.value,
    })
    publications.value = res.data
  } catch (e) {
    loadError.value = formatApiError(e)
  }
}

watch(
  () => filters.sessionId,
  async (id) => {
    await loadTerms(id)
    await Promise.all([loadExams(), loadPublications()])
  },
)
watch(
  () => [filters.classId, filters.status],
  async () => loadExams(),
)

onMounted(loadBase)

function className(id: string) {
  return classes.value.find((c) => c.id === id)?.name ?? '—'
}

// --- Create / edit exam --------------------------------------------------
const editOpen = ref(false)
const editing = ref<ExamListItem | null>(null)
const saving = ref(false)
const formError = ref<string | null>(null)
const form = reactive({
  classId: '',
  termId: '',
  name: '',
  startDate: '',
  endDate: '',
  status: 'closed' as (typeof EXAM_STATUSES)[number],
})

function openCreate() {
  editing.value = null
  Object.assign(form, {
    classId: '',
    termId: firstTermId.value,
    name: '',
    startDate: '',
    endDate: '',
    status: 'closed',
  })
  formError.value = null
  editOpen.value = true
}

function openEdit(e: ExamListItem) {
  editing.value = e
  Object.assign(form, {
    classId: e.classId,
    termId: e.termId ?? '',
    name: e.name,
    startDate: e.startDate ?? '',
    endDate: e.endDate ?? '',
    status: e.status,
  })
  formError.value = null
  editOpen.value = true
}

async function submitForm() {
  if (!filters.sessionId) return
  saving.value = true
  formError.value = null
  const payload = {
    sessionId: filters.sessionId,
    termId: form.termId || null,
    classId: form.classId,
    name: form.name.trim(),
    startDate: form.startDate || null,
    endDate: form.endDate || null,
    status: form.status,
  }
  try {
    if (editing.value) {
      await examsApi.updateExam(editing.value.id, payload)
    } else {
      await examsApi.createExam(payload)
    }
    editOpen.value = false
    await loadExams()
  } catch (e) {
    formError.value = formatApiError(e)
  } finally {
    saving.value = false
  }
}

async function toggleExamStatus(e: ExamListItem) {
  try {
    if (e.status === 'open') {
      await examsApi.closeExam(e.id)
    } else {
      await examsApi.openExam(e.id)
    }
    await loadExams()
  } catch (err) {
    loadError.value = formatApiError(err)
  }
}

// --- Manage exam subjects + scores ----------------------------------------
const manageOpen = ref(false)
const managing = ref<ExamDetail | null>(null)
const manageError = ref<string | null>(null)
const subjectForm = reactive({
  subjectId: '',
  maxScore: '100',
  examDate: '',
})

async function openManage(e: ExamListItem) {
  manageError.value = null
  try {
    managing.value = await examsApi.getExam(e.id)
    manageOpen.value = true
  } catch (err) {
    manageError.value = formatApiError(err)
  }
}

async function addSubject() {
  if (!managing.value || !subjectForm.subjectId) return
  try {
    managing.value = await examsApi.addExamSubject(
      managing.value.id,
      {
        subjectId: subjectForm.subjectId,
        maxScore: subjectForm.maxScore,
        examDate: subjectForm.examDate || null,
      },
    )
    Object.assign(subjectForm, { subjectId: '', maxScore: '100', examDate: '' })
  } catch (err) {
    manageError.value = formatApiError(err)
  }
}

async function removeSubject(subjectId: string) {
  if (!managing.value) return
  if (!confirm('Remove this subject from the exam?')) return
  try {
    await examsApi.removeExamSubject(managing.value.id, subjectId)
    managing.value = await examsApi.getExam(managing.value.id)
  } catch (err) {
    manageError.value = formatApiError(err)
  }
}

// --- Publication workflow --------------------------------------------------
async function submitPub(pub: ResultPublicationDetail) {
  try {
    await examsApi.submitPublication(pub.id)
    await loadPublications()
  } catch (e) {
    loadError.value = formatApiError(e)
  }
}
async function approvePub(pub: ResultPublicationDetail) {
  try {
    await examsApi.approvePublication(pub.id)
    await loadPublications()
  } catch (e) {
    loadError.value = formatApiError(e)
  }
}
async function publishPub(pub: ResultPublicationDetail) {
  try {
    await examsApi.publishPublication(pub.id)
    await loadPublications()
  } catch (e) {
    loadError.value = formatApiError(e)
  }
}

// --- Report cards ----------------------------------------------------------
const reportStudentId = ref('')
const reportCard = ref<ReportCardDetail | null>(null)
const reportError = ref<string | null>(null)
const reportBusy = ref(false)

async function generateReport() {
  if (!reportStudentId.value || !filters.sessionId || !firstTermId.value) return
  reportBusy.value = true
  reportError.value = null
  try {
    // Look up the student's class enrollment by listing results first.
    const summary = await examsApi.getStudentResults(
      reportStudentId.value,
      filters.sessionId,
      firstTermId.value,
    )
    if (!summary.classId) {
      throw new Error('Student is not actively enrolled.')
    }
    reportCard.value = await examsApi.generateReportCard(
      reportStudentId.value,
      {
        studentId: reportStudentId.value,
        sessionId: filters.sessionId,
        termId: firstTermId.value,
        classId: summary.classId,
        sectionId: summary.publicationStatus === 'published' ? null : null,
      },
    )
  } catch (e) {
    reportError.value = formatApiError(e)
  } finally {
    reportBusy.value = false
  }
}

async function publishReport() {
  if (!reportCard.value) return
  try {
    reportCard.value = await examsApi.publishReportCard(reportCard.value.id)
  } catch (e) {
    reportError.value = formatApiError(e)
  }
}
</script>

<template>
  <div class="space-y-6">
    <VcsPageHeader
      title="Exams &amp; Results"
      description="Configure exams, enter scores and publish class results."
    >
      <template v-if="isAdmin" #actions>
        <VcsButton @click="openCreate">New exam</VcsButton>
      </template>
    </VcsPageHeader>

    <div class="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
      <VcsSelect v-model="filters.sessionId" label="Session" :options="sessionOptions" />
      <VcsSelect v-model="filters.classId" label="Class" :options="classOptions" />
      <VcsSelect
        v-model="filters.status"
        label="Status"
        :options="statusFilterOptions"
      />
    </div>

    <p
      v-if="loadError"
      class="rounded-md bg-danger/10 p-3 text-body-sm text-danger"
    >
      {{ loadError }}
    </p>

    <VcsCard v-if="loading" flush>
      <div class="p-6">
        <VcsLoadingState variant="rows" :count="3" label="Loading exams" />
      </div>
    </VcsCard>
    <VcsCard v-else-if="exams.length === 0" flush>
      <VcsEmptyState
        title="No exams found"
        description="No exams match the selected filters."
      />
    </VcsCard>
    <div v-else class="space-y-3">
      <article
        v-for="e in exams"
        :key="e.id"
        class="rounded-lg border border-border-default bg-surface p-5 shadow-sm"
      >
        <div class="flex flex-wrap items-start justify-between gap-3">
          <div>
            <div class="flex flex-wrap items-center gap-2">
              <h2 class="text-base font-semibold text-text-primary">{{ e.name }}</h2>
              <VcsStatusBadge :status="e.status" />
            </div>
            <p class="mt-1 text-caption text-text-muted">
              {{ e.className }} · {{ e.sessionName }}
              <span v-if="e.termName"> · {{ e.termName }}</span>
              · {{ e.subjectCount }} subject(s)
            </p>
          </div>
          <div class="flex flex-wrap gap-2">
            <VcsButton
              v-if="isAdmin"
              size="sm"
              variant="secondary"
              @click="toggleExamStatus(e)"
            >
              {{ e.status === 'open' ? 'Close' : 'Open' }}
            </VcsButton>
            <VcsButton
              v-if="isAdmin"
              size="sm"
              variant="ghost"
              @click="openEdit(e)"
            >
              Edit
            </VcsButton>
            <VcsButton size="sm" variant="primary" @click="openManage(e)">
              Manage subjects &amp; scores
            </VcsButton>
          </div>
        </div>
      </article>
    </div>

    <!-- Result publications panel -->
    <VcsCard
      v-if="isAdmin || canSubmit"
      title="Result publications"
    >
      <template #actions>
        <span class="text-caption text-text-muted">
          Submit → approve → publish
        </span>
      </template>
      <p class="text-body-sm text-text-secondary">
        Submit a class's results for approval, then approve and publish.
      </p>
      <div v-if="publications.length === 0" class="mt-3 text-body-sm text-text-muted">
        No publications for the current session/term.
      </div>
      <ul v-else class="mt-3 space-y-2">
        <li
          v-for="pub in publications"
          :key="pub.id"
          class="flex flex-wrap items-center justify-between gap-3 rounded-md border border-border-default p-3"
        >
          <div>
            <p class="text-body-sm font-medium text-text-primary">
              {{ pub.className }}
              <span v-if="pub.sectionName"> · {{ pub.sectionName }}</span>
            </p>
            <p class="text-caption text-text-muted">
              {{ pub.sessionName }} · {{ pub.termName }}
            </p>
          </div>
          <div class="flex flex-wrap items-center gap-2">
            <VcsStatusBadge :status="pub.status" />
            <VcsButton
              v-if="pub.status === 'draft' && (canSubmit || isAdmin)"
              size="sm"
              variant="secondary"
              @click="submitPub(pub)"
            >
              Submit
            </VcsButton>
            <VcsButton
              v-if="pub.status === 'submitted' && canApprove"
              size="sm"
              variant="gold"
              @click="approvePub(pub)"
            >
              Approve
            </VcsButton>
            <VcsButton
              v-if="pub.status === 'approved' && canPublish"
              size="sm"
              variant="primary"
              @click="publishPub(pub)"
            >
              Publish
            </VcsButton>
          </div>
        </li>
      </ul>
    </VcsCard>

    <!-- Report card generator -->
    <VcsCard v-if="canGenerateReport" title="Generate report card">
      <p class="text-body-sm text-text-secondary">
        Compute and (optionally) publish a student's report card from
        stored assessment + exam scores.
      </p>
      <div class="mt-4 flex flex-wrap gap-2">
        <VcsInput
          v-model="reportStudentId"
          label="Student UUID"
          placeholder="Student UUID"
          class="flex-1"
        />
        <VcsButton :loading="reportBusy" @click="generateReport">
          {{ reportBusy ? 'Generating…' : 'Generate' }}
        </VcsButton>
      </div>
      <p v-if="reportError" class="mt-2 text-body-sm text-danger">
        {{ reportError }}
      </p>
      <div
        v-if="reportCard"
        class="mt-4 rounded-md border border-border-default p-4"
      >
        <p class="text-body-sm font-medium text-text-primary">
          {{ reportCard.studentName }} ({{ reportCard.admissionNumber }})
        </p>
        <p class="text-caption text-text-muted">
          {{ reportCard.className }} · {{ reportCard.termName }}
        </p>
        <p class="mt-2 text-body-sm text-text-secondary">
          Total: {{ reportCard.totalScore ?? '—' }} ·
          Average: {{ reportCard.averageScore ?? '—' }}% ·
          Grade: {{ reportCard.overallGrade ?? '—' }}
        </p>
        <VcsButton
          v-if="reportCard.status !== 'published' && canPublish"
          size="sm"
          class="mt-3"
          @click="publishReport"
        >
          Publish
        </VcsButton>
      </div>
    </VcsCard>

    <!-- Create / edit exam modal -->
    <VcsModal
      :open="editOpen"
      :title="editing ? 'Edit exam' : 'New exam'"
      @close="editOpen = false"
    >
      <form class="space-y-4" @submit.prevent="submitForm">
        <p
          v-if="formError"
          class="rounded-md bg-danger/10 p-3 text-body-sm text-danger"
        >
          {{ formError }}
        </p>
        <VcsSelect
          v-model="form.classId"
          label="Class"
          :options="formClassOptions"
          placeholder="Select class"
          required
        />
        <VcsSelect
          v-model="form.termId"
          label="Term"
          :options="formTermOptions"
        />
        <VcsInput v-model="form.name" label="Name" required />
        <div class="grid gap-4 sm:grid-cols-2">
          <VcsInput v-model="form.startDate" label="Start date" type="date" />
          <VcsInput v-model="form.endDate" label="End date" type="date" />
        </div>
        <VcsSelect
          v-model="form.status"
          label="Status"
          :options="formStatusOptions"
        />
      </form>
      <template #footer>
        <VcsButton variant="secondary" @click="editOpen = false">
          Cancel
        </VcsButton>
        <VcsButton :loading="saving" @click="submitForm">
          {{ saving ? 'Saving…' : 'Save' }}
        </VcsButton>
      </template>
    </VcsModal>

    <!-- Manage exam subjects + scores modal -->
    <VcsModal
      :open="manageOpen && !!managing"
      :title="managing ? `${managing.name} · ${className(managing.classId)}` : ''"
      size="lg"
      @close="manageOpen = false"
    >
      <div class="space-y-6">
        <p
          v-if="manageError"
          class="rounded-md bg-danger/10 p-3 text-body-sm text-danger"
        >
          {{ manageError }}
        </p>

        <section>
          <h4 class="text-body-sm font-semibold text-text-primary">Exam subjects</h4>
          <ul class="mt-2 space-y-1">
            <li
              v-for="s in managing?.subjects ?? []"
              :key="s.subjectId"
              class="flex items-center justify-between rounded-md border border-border-default p-2 text-body-sm"
            >
              <span class="text-text-primary">
                {{ s.subjectName }}
                <span class="text-caption text-text-muted">/ max {{ s.maxScore }}</span>
              </span>
              <VcsButton
                v-if="isAdmin"
                size="sm"
                variant="ghost"
                @click="removeSubject(s.subjectId)"
              >
                Remove
              </VcsButton>
            </li>
          </ul>
          <div v-if="isAdmin" class="mt-3 flex flex-wrap items-end gap-2">
            <VcsSelect
              v-model="subjectForm.subjectId"
              label="Subject"
              :options="subjectOptions"
              placeholder="Add subject…"
            />
            <VcsInput
              v-model="subjectForm.maxScore"
              label="Max score"
              placeholder="100"
            />
            <VcsInput v-model="subjectForm.examDate" label="Exam date" type="date" />
            <VcsButton @click="addSubject">Add</VcsButton>
          </div>
        </section>

        <section v-if="canEnterScores">
          <h4 class="text-body-sm font-semibold text-text-primary">Score entry</h4>
          <p class="mt-1 text-caption text-text-muted">
            Use the dedicated score-entry page to enter assessment and exam
            scores against your class roster.
          </p>
          <VcsButton class="mt-2" variant="secondary" to="/exam-results/enter">
            Open score entry →
          </VcsButton>
        </section>
      </div>
      <template #footer>
        <VcsButton variant="secondary" @click="manageOpen = false">
          Close
        </VcsButton>
      </template>
    </VcsModal>
  </div>
</template>
