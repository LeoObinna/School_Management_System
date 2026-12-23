<script setup lang="ts">
import { useAuthStore } from '~/stores/auth'
import { academicsApi } from '~/services/academics'
import { examsApi } from '~/services/exams'
import { peopleApi } from '~/services/people'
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
  Student,
  StudentEnrollmentDetail,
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
const canPublishReport = computed(() => auth.can('report_cards.publish'))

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
    reportTermId.value = ''
    return
  }
  const page = await academicsApi.listTerms({ sessionId, perPage: 50 })
  terms.value = page.data
  firstTermId.value =
    terms.value.find((t) => t.isCurrent)?.id ?? terms.value[0]?.id ?? ''
  if (!terms.value.some((term) => term.id === reportTermId.value)) {
    reportTermId.value = firstTermId.value
  }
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

onMounted(async () => {
  await loadBase()
  if (canGenerateReport.value) await loadReportStudents()
})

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

// --- Moderation + paper locking (§6) --------------------------------------
async function submitModeration(e: ExamListItem) {
  try {
    await examsApi.submitForModeration(e.id)
    await loadExams()
  } catch (err) {
    loadError.value = formatApiError(err)
  }
}

async function moderateExam(e: ExamListItem, decision: 'approved' | 'rejected') {
  const notes = decision === 'rejected'
    ? (window.prompt('Reason for rejection (optional):') ?? null)
    : null
  try {
    await examsApi.moderate(e.id, { decision, notes })
    await loadExams()
  } catch (err) {
    loadError.value = formatApiError(err)
  }
}

async function togglePaperLock(e: ExamListItem) {
  try {
    await examsApi.setPaperLock(e.id, { locked: !e.paperLockedAt })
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
const reportStudents = ref<Student[]>([])
const reportStudentId = ref('')
const reportTermId = ref('')
const reportEnrollment = ref<StudentEnrollmentDetail | null>(null)
const reportCard = ref<ReportCardDetail | null>(null)
const reportCards = ref<ReportCardDetail[]>([])
const reportError = ref<string | null>(null)
const reportBusy = ref(false)
const reportContextLoading = ref(false)
const reportForm = reactive({
  attendanceSummary: '',
  teacherRemark: '',
  principalRemark: '',
})

const reportStudentOptions = computed(() =>
  reportStudents.value.map((student) => ({
    label: `${student.firstName} ${student.lastName} (${student.admissionNumber})`,
    value: student.id,
  })),
)
const reportTermOptions = computed(() =>
  terms.value.map((term) => ({ label: term.name, value: term.id })),
)
const latestReportVersion = computed(() =>
  Math.max(0, ...reportCards.value.map((card) => card.version)),
)
const canPublishSelectedReport = computed(() => {
  const card = reportCard.value
  return Boolean(
    canPublishReport.value &&
    card &&
    card.status !== 'published' &&
    !card.archivedAt &&
    card.version === latestReportVersion.value,
  )
})

async function loadReportStudents() {
  try {
    const page = await peopleApi.listStudents({ perPage: 100 })
    reportStudents.value = page.data
    if (!reportStudentId.value) {
      reportStudentId.value = page.data[0]?.id ?? ''
    }
  } catch (e) {
    reportError.value = formatApiError(e)
  }
}

function selectReportVersion(card: ReportCardDetail) {
  reportCard.value = card
}

async function loadReportContext() {
  reportCard.value = null
  reportCards.value = []
  reportEnrollment.value = null
  Object.assign(reportForm, {
    attendanceSummary: '',
    teacherRemark: '',
    principalRemark: '',
  })
  if (!reportStudentId.value || !filters.sessionId || !reportTermId.value) return

  reportContextLoading.value = true
  reportError.value = null
  try {
    const [profile, history] = await Promise.all([
      peopleApi.getStudentProfile(reportStudentId.value),
      examsApi.listStudentReportCards(reportStudentId.value, {
        sessionId: filters.sessionId,
        termId: reportTermId.value,
        perPage: 50,
      }),
    ])
    reportEnrollment.value = profile.enrollments.find(
      (enrollment) =>
        enrollment.sessionId === filters.sessionId &&
        enrollment.status === 'active',
    ) ?? null
    reportCards.value = [...history.data].sort((a, b) => b.version - a.version)
    reportCard.value = reportCards.value.find((card) => !card.archivedAt) ??
      reportCards.value[0] ?? null
    if (reportCard.value) {
      Object.assign(reportForm, {
        attendanceSummary: reportCard.value.attendanceSummary ?? '',
        teacherRemark: reportCard.value.teacherRemark ?? '',
        principalRemark: reportCard.value.principalRemark ?? '',
      })
    }
  } catch (e) {
    reportError.value = formatApiError(e)
  } finally {
    reportContextLoading.value = false
  }
}

watch(reportStudentId, loadReportContext)
watch(reportTermId, loadReportContext)

async function generateReport() {
  const enrollment = reportEnrollment.value
  if (
    !reportStudentId.value ||
    !filters.sessionId ||
    !reportTermId.value ||
    !enrollment
  ) return

  reportBusy.value = true
  reportError.value = null
  try {
    reportCard.value = await examsApi.generateReportCard(reportStudentId.value, {
      studentId: reportStudentId.value,
      sessionId: filters.sessionId,
      termId: reportTermId.value,
      classId: enrollment.classId,
      sectionId: enrollment.sectionId,
      attendanceSummary: reportForm.attendanceSummary.trim() || null,
      teacherRemark: reportForm.teacherRemark.trim() || null,
      principalRemark: reportForm.principalRemark.trim() || null,
    })
    await loadReportContext()
  } catch (e) {
    reportError.value = formatApiError(e)
  } finally {
    reportBusy.value = false
  }
}

async function publishReport() {
  if (!reportCard.value || !canPublishSelectedReport.value) return
  reportBusy.value = true
  reportError.value = null
  try {
    await examsApi.publishReportCard(reportCard.value.id)
    await loadReportContext()
  } catch (e) {
    reportError.value = formatApiError(e)
  } finally {
    reportBusy.value = false
  }
}

function formatReportDate(value: string): string {
  const date = new Date(value)
  return Number.isNaN(date.getTime()) ? value : date.toLocaleDateString('en-NG')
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
              <span class="text-caption text-text-muted">
                Moderation: {{ e.moderationStatus }}
              </span>
              <span
                v-if="e.paperLockedAt"
                class="text-caption font-semibold text-danger"
              >
                Paper locked
              </span>
            </div>
            <p class="mt-1 text-caption text-text-muted">
              {{ e.className }} · {{ e.sessionName }}
              <span v-if="e.termName"> · {{ e.termName }}</span>
              · {{ e.subjectCount }} subject(s)
            </p>
          </div>
          <div class="flex flex-wrap gap-2">
            <VcsButton
              v-if="isAdmin && (e.moderationStatus === 'draft' || e.moderationStatus === 'rejected')"
              size="sm"
              variant="secondary"
              @click="submitModeration(e)"
            >
              Submit for moderation
            </VcsButton>
            <template v-if="canApprove && e.moderationStatus === 'submitted'">
              <VcsButton size="sm" @click="moderateExam(e, 'approved')">
                Approve
              </VcsButton>
              <VcsButton
                size="sm"
                variant="secondary"
                @click="moderateExam(e, 'rejected')"
              >
                Reject
              </VcsButton>
            </template>
            <VcsButton
              v-if="canApprove && e.moderationStatus === 'approved'"
              size="sm"
              variant="secondary"
              @click="togglePaperLock(e)"
            >
              {{ e.paperLockedAt ? 'Unlock paper' : 'Lock paper' }}
            </VcsButton>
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
    <VcsCard v-if="canGenerateReport" title="Report cards">
      <template #actions>
        <span class="text-caption text-text-muted">Versioned generation and publishing</span>
      </template>
      <p class="text-body-sm text-text-secondary">
        Generate a report card from stored scores. Regenerating updates the current
        draft; after publication it creates a correction draft instead.
      </p>

      <form class="mt-5 space-y-4" @submit.prevent="generateReport">
        <div class="grid gap-4 sm:grid-cols-2">
          <VcsSelect
            v-model="reportStudentId"
            label="Student"
            :options="reportStudentOptions"
            placeholder="Select a student"
            required
          />
          <VcsSelect
            v-model="reportTermId"
            label="Term"
            :options="reportTermOptions"
            placeholder="Select a term"
            required
          />
        </div>

        <p v-if="reportContextLoading" class="text-body-sm text-text-muted" role="status">
          Loading enrollment and report-card history…
        </p>
        <div
          v-else-if="reportEnrollment"
          class="rounded-md bg-surface-subtle p-3 text-body-sm text-text-secondary"
        >
          <span class="font-medium text-text-primary">Enrollment:</span>
          {{ reportEnrollment.className }}
          <template v-if="reportEnrollment.sectionName">
            · {{ reportEnrollment.sectionName }}
          </template>
          · {{ reportEnrollment.sessionName }}
        </div>
        <p
          v-else-if="reportStudentId && reportTermId"
          class="rounded-md bg-warning/10 p-3 text-body-sm text-warning"
        >
          This student has no active enrollment in the selected session, so a
          report card cannot be generated.
        </p>

        <div class="grid gap-4 lg:grid-cols-3">
          <label class="block space-y-1.5">
            <span class="block text-body-sm font-semibold text-text-primary">Attendance summary</span>
            <textarea
              v-model="reportForm.attendanceSummary"
              rows="3"
              maxlength="2000"
              class="w-full rounded-md border border-border-strong bg-surface px-3.5 py-3 text-body text-text-primary focus:border-brand-primary focus:outline-none focus:ring-2 focus:ring-brand-primary/25"
            />
          </label>
          <label class="block space-y-1.5">
            <span class="block text-body-sm font-semibold text-text-primary">Class teacher's remark</span>
            <textarea
              v-model="reportForm.teacherRemark"
              rows="3"
              maxlength="5000"
              class="w-full rounded-md border border-border-strong bg-surface px-3.5 py-3 text-body text-text-primary focus:border-brand-primary focus:outline-none focus:ring-2 focus:ring-brand-primary/25"
            />
          </label>
          <label class="block space-y-1.5">
            <span class="block text-body-sm font-semibold text-text-primary">Principal's remark</span>
            <textarea
              v-model="reportForm.principalRemark"
              rows="3"
              maxlength="5000"
              class="w-full rounded-md border border-border-strong bg-surface px-3.5 py-3 text-body text-text-primary focus:border-brand-primary focus:outline-none focus:ring-2 focus:ring-brand-primary/25"
            />
          </label>
        </div>

        <VcsButton
          type="submit"
          :loading="reportBusy"
          :disabled="!reportEnrollment || reportContextLoading || !reportTermId"
        >
          Generate / update draft
        </VcsButton>
      </form>

      <p v-if="reportError" class="mt-3 text-body-sm text-danger" role="alert">
        {{ reportError }}
      </p>

      <section
        v-if="reportCard"
        class="mt-5 rounded-md border border-border-default p-4"
      >
        <div class="flex flex-wrap items-start justify-between gap-3">
          <div>
            <div class="flex flex-wrap items-center gap-2">
              <h3 class="text-body font-semibold text-text-primary">
                {{ reportCard.studentName }} · Version {{ reportCard.version }}
              </h3>
              <VcsStatusBadge :status="reportCard.status" />
              <VcsBadge v-if="reportCard.archivedAt" tone="neutral">Archived</VcsBadge>
            </div>
            <p class="mt-1 text-caption text-text-muted">
              {{ reportCard.admissionNumber }} · {{ reportCard.className }}
              <template v-if="reportCard.sectionName"> · {{ reportCard.sectionName }}</template>
              · {{ reportCard.termName }}
            </p>
          </div>
          <div class="flex flex-wrap gap-2">
            <VcsButton
              size="sm"
              variant="secondary"
              :to="`/report-cards/${reportCard.id}`"
            >
              Preview
            </VcsButton>
            <VcsButton
              v-if="canPublishSelectedReport"
              size="sm"
              :loading="reportBusy"
              @click="publishReport"
            >
              Publish latest version
            </VcsButton>
          </div>
        </div>
        <p class="mt-3 text-body-sm text-text-secondary">
          Total: {{ reportCard.totalScore ?? '—' }} ·
          Average: {{ reportCard.averageScore ?? '—' }}% ·
          Grade: {{ reportCard.overallGrade ?? '—' }}
        </p>
        <p v-if="reportCard.archivedAt" class="mt-2 text-caption text-text-muted">
          This version is retained for staff history and is not visible to families.
        </p>
      </section>

      <section v-if="reportCards.length" class="mt-5 border-t border-border-default pt-4">
        <h3 class="text-body-sm font-semibold text-text-primary">Version history</h3>
        <p class="mt-1 text-caption text-text-muted">
          Publishing the latest version atomically archives every earlier version.
        </p>
        <ul class="mt-3 space-y-2">
          <li
            v-for="version in reportCards"
            :key="version.id"
            class="flex flex-wrap items-center justify-between gap-3 rounded-md border border-border-default p-3"
            :class="version.id === reportCard?.id ? 'bg-brand-primary/5' : ''"
          >
            <div class="flex flex-wrap items-center gap-2">
              <span class="text-body-sm font-medium text-text-primary">v{{ version.version }}</span>
              <VcsStatusBadge :status="version.status" />
              <VcsBadge v-if="version.archivedAt" tone="neutral">Archived</VcsBadge>
              <span class="text-caption text-text-muted">
                Updated {{ formatReportDate(version.updatedAt) }}
              </span>
            </div>
            <VcsButton size="sm" variant="ghost" @click="selectReportVersion(version)">
              View summary
            </VcsButton>
          </li>
        </ul>
      </section>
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
