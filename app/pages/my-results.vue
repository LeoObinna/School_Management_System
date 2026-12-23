<script setup lang="ts">
import { useAuthStore } from '~/stores/auth'
import { academicsApi } from '~/services/academics'
import { examsApi } from '~/services/exams'
import { formatApiError } from '~/utils/errors'
import type {
  AcademicSession,
  MySchoolContext,
  ReportCardDetail,
  StudentResultSummary,
  Term,
} from '~/shared/types'

definePageMeta({
  layout: 'staff',
  permissions: ['exam_results.view'],
  middleware: ['family-portal-layout'],
})

const auth = useAuthStore()
const isStaff = computed(
  () =>
    auth.hasRole('admin', 'super_admin', 'teacher') ||
    auth.can('exam_results.enter'),
)

// --- School context (studentId / children) --------------------------------
const ctx = ref<MySchoolContext | null>(null)
const ctxLoading = ref(true)
const ctxError = ref<string | null>(null)
const selectedStudentId = ref('')

async function loadContext() {
  ctxLoading.value = true
  ctxError.value = null
  try {
    ctx.value = await examsApi.getMySchoolContext()
    if (ctx.value.studentId) {
      selectedStudentId.value = ctx.value.studentId
    } else if (ctx.value.children[0]) {
      selectedStudentId.value = ctx.value.children[0].id
    }
  } catch (e) {
    ctxError.value = formatApiError(e)
  } finally {
    ctxLoading.value = false
  }
}

// --- Reference data --------------------------------------------------------
const sessions = ref<AcademicSession[]>([])
const terms = ref<Term[]>([])
const currentSessionId = ref('')
const selectedTermId = ref('')

async function loadSessions() {
  try {
    const page = await academicsApi.listSessions({ perPage: 100 })
    sessions.value = page.data
    currentSessionId.value =
      sessions.value.find((s) => s.isCurrent)?.id ?? sessions.value[0]?.id ?? ''
    await loadTerms(currentSessionId.value)
  } catch (e) {
    ctxError.value = formatApiError(e)
  }
}

async function loadTerms(sessionId: string) {
  if (!sessionId) {
    terms.value = []
    return
  }
  try {
    const page = await academicsApi.listTerms({ sessionId, perPage: 50 })
    terms.value = page.data
    selectedTermId.value =
      terms.value.find((t) => t.isCurrent)?.id ?? terms.value[0]?.id ?? ''
  } catch (e) {
    ctxError.value = formatApiError(e)
  }
}

// --- Results + report cards ----------------------------------------------
const summary = ref<StudentResultSummary | null>(null)
const reportCards = ref<ReportCardDetail[]>([])
const loadingData = ref(false)
const dataError = ref<string | null>(null)

async function loadData() {
  if (!selectedStudentId.value || !currentSessionId.value || !selectedTermId.value) {
    summary.value = null
    reportCards.value = []
    return
  }
  loadingData.value = true
  dataError.value = null
  try {
    const [results, cards] = await Promise.all([
      examsApi.getStudentResults(
        selectedStudentId.value,
        currentSessionId.value,
        selectedTermId.value,
      ),
      examsApi.listStudentReportCards(selectedStudentId.value, {
        sessionId: currentSessionId.value,
        termId: selectedTermId.value,
        perPage: 10,
      }),
    ])
    summary.value = results
    reportCards.value = cards.data
  } catch (e) {
    summary.value = null
    reportCards.value = []
    dataError.value = formatApiError(e)
  } finally {
    loadingData.value = false
  }
}

const visibleReportCard = computed(() =>
  reportCards.value.find(
    (c) =>
      c.studentId === selectedStudentId.value &&
      c.sessionId === currentSessionId.value &&
      c.termId === selectedTermId.value &&
      c.status === 'published',
  ) ?? null,
)

// --- Lifecycle ------------------------------------------------------------
watch(
  () => currentSessionId.value,
  async (id) => {
    await loadTerms(id)
    await loadData()
  },
)
watch(
  () => selectedTermId.value,
  async () => {
    await loadData()
  },
)
watch(
  () => selectedStudentId.value,
  async () => {
    await loadData()
  },
)

onMounted(async () => {
  await loadContext()
  if (!ctxError.value) {
    await loadSessions()
    if (selectedStudentId.value && currentSessionId.value && selectedTermId.value) {
      await loadData()
    }
  }
})

const isParent = computed(
  () => Boolean(ctx.value && ctx.value.children.length > 0),
)
const isStudent = computed(
  () => Boolean(ctx.value && ctx.value.studentId),
)
const showEmptyState = computed(
  () =>
    !ctxLoading.value &&
    !loadingData.value &&
    !summary.value &&
    !dataError.value &&
    (isStaff.value || isParent.value || isStudent.value) &&
    selectedStudentId.value !== '',
)
</script>

<template>
  <div class="space-y-6">
    <VcsPageHeader
      title="My results"
      description="Published exam results and report cards for the selected term."
    />

    <VcsCard v-if="ctxLoading" flush>
      <div class="p-6">
        <VcsLoadingState variant="rows" :count="2" label="Loading results" />
      </div>
    </VcsCard>
    <p
      v-else-if="ctxError"
      class="rounded-md bg-danger/10 p-3 text-body-sm text-danger"
    >
      {{ ctxError }}
    </p>

    <div
      v-else-if="!isStaff && !isParent && !isStudent"
      class="rounded-md bg-warning/10 p-4 text-body-sm text-warning"
    >
      Your account is not linked to a student profile. Please contact the
      school office if you expected to see results here.
    </div>

    <template v-else>
      <!-- Filters -->
      <VcsCard>
        <div class="flex flex-wrap items-end gap-3">
          <VcsSelect
            v-if="isParent"
            v-model="selectedStudentId"
            label="Child"
            class="w-full sm:w-56"
            :options="(ctx?.children ?? []).map((child) => ({
              label: child.name + ' (' + (child.admissionNumber ?? '—') + ')',
              value: child.id,
            }))"
          />
          <VcsSelect
            v-model="currentSessionId"
            label="Session"
            class="w-full sm:w-56"
            :options="sessions.map((s) => ({ label: s.name, value: s.id }))"
          />
          <VcsSelect
            v-model="selectedTermId"
            label="Term"
            class="w-full sm:w-56"
            :options="terms.map((t) => ({ label: t.name, value: t.id }))"
          />
          <VcsStatusBadge
            v-if="summary?.publicationStatus"
            :status="summary?.publicationStatus ?? ''"
            class="ml-auto"
          />
        </div>
      </VcsCard>

      <VcsCard v-if="loadingData" flush>
        <div class="p-6">
          <VcsLoadingState variant="rows" :count="2" label="Loading results" />
        </div>
      </VcsCard>
      <p
        v-else-if="dataError"
        class="rounded-md bg-danger/10 p-3 text-body-sm text-danger"
      >
        {{ dataError }}
      </p>

      <template v-else-if="summary">
        <!-- Summary -->
        <VcsCard>
          <div class="flex flex-wrap items-baseline justify-between gap-2">
            <div>
              <h2 class="text-h5 text-text-primary">
                {{ summary.studentName }}
              </h2>
              <p class="text-caption text-text-muted">
                {{ summary.admissionNumber }} · {{ summary.className ?? '—' }} ·
                {{ summary.sessionName }}
                <template v-if="summary.termName">
                  · {{ summary.termName }}
                </template>
              </p>
            </div>
            <dl class="grid grid-cols-2 gap-4 text-right text-body-sm sm:grid-cols-4">
              <div>
                <dt class="text-caption text-text-muted">Total</dt>
                <dd class="font-medium text-text-primary">
                  {{ summary.totalScore ?? '—' }}
                </dd>
              </div>
              <div>
                <dt class="text-caption text-text-muted">Average</dt>
                <dd class="font-medium text-text-primary">
                  {{ summary.averageScore ?? '—' }}%
                </dd>
              </div>
              <div>
                <dt class="text-caption text-text-muted">Grade</dt>
                <dd class="font-medium text-text-primary">
                  {{ summary.overallGrade ?? '—' }}
                </dd>
              </div>
              <div v-if="summary.position">
                <dt class="text-caption text-text-muted">Position</dt>
                <dd class="font-medium text-text-primary">
                  {{ summary.position }}<template v-if="summary.positionOutOf"> / {{ summary.positionOutOf }}</template>
                </dd>
              </div>
            </dl>
          </div>
        </VcsCard>

        <!-- Subject results -->
        <VcsTable v-if="summary.subjects.length">
          <template #caption>Subject results</template>
          <template #header>
            <tr>
              <th scope="col">Subject</th>
              <th scope="col" class="text-right">Assessment</th>
              <th scope="col" class="text-right">Exam</th>
              <th scope="col" class="text-right">Total</th>
              <th scope="col" class="text-right">%</th>
              <th scope="col" class="text-right">Grade</th>
            </tr>
          </template>
          <tr
            v-for="subject in summary.subjects"
            :key="subject.subjectId"
          >
            <td>
              <div class="font-medium text-text-primary">
                {{ subject.subjectName }}
              </div>
              <div
                v-if="subject.subjectCode"
                class="text-caption text-text-muted"
              >
                {{ subject.subjectCode }}
              </div>
            </td>
            <td class="text-right text-text-secondary">
              {{ subject.assessmentScores.reduce(
                (acc, s) => acc + Number(s.score), 0) }} /
              {{ subject.assessmentScores.reduce(
                (acc, s) => acc + Number(s.maxScore), 0) }}
            </td>
            <td class="text-right text-text-secondary">
              {{ subject.examScores.reduce(
                (acc, s) => acc + Number(s.score), 0) }} /
              {{ subject.examScores.reduce(
                (acc, s) => acc + Number(s.maxScore), 0) }}
            </td>
            <td class="text-right font-medium text-text-primary">
              {{ subject.totalScore }} / {{ subject.maxScore }}
            </td>
            <td class="text-right text-text-primary">
              {{ subject.percentage }}%
            </td>
            <td class="text-right font-medium text-text-primary">
              {{ subject.grade ?? '—' }}
            </td>
          </tr>
        </VcsTable>

        <!-- Report card -->
        <VcsCard v-if="visibleReportCard" title="Report card">
          <template #actions>
            <VcsStatusBadge status="published" />
            <VcsButton
              size="sm"
              variant="secondary"
              :to="`/report-cards/${visibleReportCard.id}`"
            >
              View report card
            </VcsButton>
          </template>
          <dl class="grid grid-cols-2 gap-3 text-body-sm sm:grid-cols-4">
            <div>
              <dt class="text-caption text-text-muted">Total</dt>
              <dd class="font-medium text-text-primary">
                {{ visibleReportCard.totalScore ?? '—' }}
              </dd>
            </div>
            <div>
              <dt class="text-caption text-text-muted">Average</dt>
              <dd class="font-medium text-text-primary">
                {{ visibleReportCard.averageScore ?? '—' }}%
              </dd>
            </div>
            <div>
              <dt class="text-caption text-text-muted">Grade</dt>
              <dd class="font-medium text-text-primary">
                {{ visibleReportCard.overallGrade ?? '—' }}
              </dd>
            </div>
            <div>
              <dt class="text-caption text-text-muted">Published</dt>
              <dd class="font-medium text-text-primary">
                {{ visibleReportCard.publishedAt
                  ? new Date(visibleReportCard.publishedAt).toLocaleDateString('en-NG')
                  : '—' }}
              </dd>
            </div>
          </dl>
          <div
            v-if="visibleReportCard.attendanceSummary"
            class="mt-3 text-body-sm text-text-secondary"
          >
            <span class="font-medium">Attendance:</span>
            {{ visibleReportCard.attendanceSummary }}
          </div>
          <div
            v-if="visibleReportCard.teacherRemark"
            class="mt-3 text-body-sm text-text-secondary"
          >
            <span class="font-medium">Teacher's remark:</span>
            {{ visibleReportCard.teacherRemark }}
          </div>
          <div
            v-if="visibleReportCard.principalRemark"
            class="mt-2 text-body-sm text-text-secondary"
          >
            <span class="font-medium">Principal's remark:</span>
            {{ visibleReportCard.principalRemark }}
          </div>
        </VcsCard>

        <p
          v-else-if="summary.publicationStatus === 'published'"
          class="rounded-md bg-warning/10 p-3 text-body-sm text-warning"
        >
          Results are published, but no report card has been generated yet.
        </p>
      </template>

      <VcsCard v-else-if="showEmptyState" flush>
        <VcsEmptyState title="No published results found for the selected term." />
      </VcsCard>
    </template>
  </div>
</template>
