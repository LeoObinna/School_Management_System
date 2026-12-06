<script setup lang="ts">
/**
 * Teacher self-service: score entry (Phase 7 Option B).
 *
 * Replaces the stub grid in /exams.vue with a class-roster-driven
 * score-entry page. Two modes share the same layout:
 *
 *   - 'ca'   continuous assessment via /assessment-scores/bulk
 *   - 'exam' exam scores via /exams/:id/scores
 *
 * The teacher's class assignments (resolved server-side via
 * /teacher-assignments/me) drive the class and subject dropdowns; the
 * roster comes from /teachers/me/students (also server-side scoped to
 * the caller). Existing CA scores are pre-loaded via
 * /assessment-scores so the grid shows what's already recorded; exam
 * scores are not pre-loaded because no public list endpoint exists —
 * the bulk upsert is idempotent via onConflictDoUpdate, so re-entering
 * overwrites cleanly.
 *
 * Backend authorization (assertCanEnterForStudent + publication lock
 * via assertScoresUnlocked) is enforced in exams.ts; this page never
 * trusts client-only checks.
 */
import { academicsApi } from '~/services/academics'
import { examsApi } from '~/services/exams'
import { teachersApi } from '~/services/teachers'
import { formatApiError } from '~/utils/errors'
import type {
  AcademicSession,
  AssessmentScoreDetail,
  AssessmentType,
  ExamDetail,
  ExamListItem,
  TeacherClassAssignmentDetail,
  TeacherStudentRow,
  Term,
} from '~/shared/types'

definePageMeta({ layout: 'staff', permissions: ['exam_results.enter'] })

useHead({ title: 'Enter Scores — Teacher' })

type Mode = 'ca' | 'exam'

const mode = ref<Mode>('ca')
const loading = ref(true)
const loadError = ref<string | null>(null)

const sessions = ref<AcademicSession[]>([])
const terms = ref<Term[]>([])
const myClasses = ref<TeacherClassAssignmentDetail[]>([])
const assessmentTypes = ref<AssessmentType[]>([])
const examList = ref<ExamListItem[]>([])
const examDetail = ref<ExamDetail | null>(null)

const filters = reactive({
  sessionId: '',
  termId: '',
  classId: '',
  subjectId: '',
  assessmentTypeId: '',
  maxScore: '100',
  examId: '',
  examSubjectId: '',
})

const roster = ref<TeacherStudentRow[]>([])
const existingScores = ref<AssessmentScoreDetail[]>([])
const scoreRows = ref<{ studentId: string; admissionNumber: string; name: string; score: string }[]>([])
const busy = ref(false)
const formError = ref<string | null>(null)
const formOk = ref<string | null>(null)

// --- Filtered option lists ----------------------------------------------
const classOptions = computed(() => {
  // Distinct classes from my teacher_class_assignments for the picked session
  const seen = new Set<string>()
  const out: { classId: string; className: string; sectionName: string | null }[] = []
  for (const row of myClasses.value) {
    if (filters.sessionId && row.sessionId !== filters.sessionId) continue
    if (seen.has(row.classId)) continue
    seen.add(row.classId)
    out.push({
      classId: row.classId,
      className: row.className,
      sectionName: row.sectionName,
    })
  }
  return out
})

const subjectOptions = computed(() => {
  // Subjects the teacher is assigned to teach for the picked class+session
  const seen = new Set<string>()
  const out: { subjectId: string; subjectName: string }[] = []
  for (const row of myClasses.value) {
    if (row.classId !== filters.classId) continue
    if (filters.sessionId && row.sessionId !== filters.sessionId) continue
    if (seen.has(row.subjectId)) continue
    seen.add(row.subjectId)
    out.push({ subjectId: row.subjectId, subjectName: row.subjectName })
  }
  return out
})

const examOptions = computed(() =>
  examList.value.filter(
    (e) =>
      (!filters.sessionId || e.sessionId === filters.sessionId) &&
      (!filters.classId || e.classId === filters.classId),
  ),
)

const examSubjectOptions = computed(() => examDetail.value?.subjects ?? [])

const activeAssessmentTypes = computed(() =>
  assessmentTypes.value.filter((t) => t.isActive),
)

// --- Initial load -------------------------------------------------------
async function loadBase() {
  loading.value = true
  loadError.value = null
  try {
    const [sessPage, classPage, typesPage] = await Promise.all([
      academicsApi.listSessions({ perPage: 100 }),
      teachersApi.listMyClasses(),
      examsApi.listAssessmentTypes({ perPage: 100 }),
    ])
    sessions.value = sessPage.data
    myClasses.value = classPage.data
    assessmentTypes.value = typesPage.data
    const current =
      sessions.value.find((s) => s.isCurrent) ?? sessions.value[0]
    if (current) {
      filters.sessionId = current.id
      await loadTerms(current.id)
      const term =
        terms.value.find((t) => t.isCurrent) ?? terms.value[0]
      if (term) filters.termId = term.id
    }
  } catch (e) {
    loadError.value = formatApiError(e)
  } finally {
    loading.value = false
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
  } catch (e) {
    terms.value = []
    loadError.value = formatApiError(e)
  }
}

async function loadExamsForClass() {
  examList.value = []
  examDetail.value = null
  filters.examId = ''
  filters.examSubjectId = ''
  if (!filters.sessionId || !filters.classId) return
  try {
    const res = await examsApi.listExams({
      sessionId: filters.sessionId,
      classId: filters.classId,
    })
    examList.value = res.data
  } catch (e) {
    loadError.value = formatApiError(e)
  }
}

async function loadExamDetail() {
  examDetail.value = null
  filters.examSubjectId = ''
  if (!filters.examId) return
  try {
    examDetail.value = await examsApi.getExam(filters.examId)
  } catch (e) {
    loadError.value = formatApiError(e)
  }
}

// --- Roster + score grid -----------------------------------------------
async function loadRoster() {
  roster.value = []
  scoreRows.value = []
  existingScores.value = []
  if (!filters.classId) return
  try {
    const res = await teachersApi.listMyStudents({
      page: 1,
      perPage: 100,
      order: 'asc',
      classId: filters.classId,
    })
    roster.value = res.data
    scoreRows.value = res.data.map((s) => ({
      studentId: s.id,
      admissionNumber: s.admissionNumber,
      name: `${s.firstName} ${s.lastName}`.trim(),
      score: '',
    }))
    if (mode.value === 'ca') await loadExistingCaScores()
  } catch (e) {
    loadError.value = formatApiError(e)
  }
}

async function loadExistingCaScores() {
  if (
    !filters.sessionId ||
    !filters.subjectId ||
    !filters.assessmentTypeId
  ) {
    return
  }
  try {
    const res = await examsApi.listAssessmentScores({
      sessionId: filters.sessionId,
      termId: filters.termId || undefined,
      subjectId: filters.subjectId,
      assessmentTypeId: filters.assessmentTypeId,
      perPage: 100,
    })
    existingScores.value = res.data
    const byStudent = new Map(
      res.data.map((r) => [r.studentId, r.score]),
    )
    for (const row of scoreRows.value) {
      const existing = byStudent.get(row.studentId)
      if (existing !== undefined) row.score = existing
    }
  } catch (e) {
    loadError.value = formatApiError(e)
  }
}

// --- React to filter changes -------------------------------------------
watch(
  () => filters.sessionId,
  async (id) => {
    await loadTerms(id)
    filters.termId =
      terms.value.find((t) => t.isCurrent)?.id ?? terms.value[0]?.id ?? ''
    await loadExamsForClass()
  },
)

watch(
  () => filters.classId,
  async () => {
    formError.value = null
    formOk.value = null
    await loadExamsForClass()
    await loadRoster()
  },
)

watch(
  () => [
    filters.sessionId,
    filters.termId,
    filters.subjectId,
    filters.assessmentTypeId,
  ],
  async () => {
    formError.value = null
    formOk.value = null
    if (mode.value === 'ca') await loadExistingCaScores()
  },
)

watch(
  () => filters.examId,
  async () => {
    formError.value = null
    formOk.value = null
    await loadExamDetail()
  },
)

watch(
  () => filters.examSubjectId,
  () => {
    formError.value = null
    formOk.value = null
  },
)

watch(mode, () => {
  formError.value = null
  formOk.value = null
})

onMounted(loadBase)

// --- Save --------------------------------------------------------------
const canSaveCa = computed(
  () =>
    !!(
      filters.sessionId &&
      filters.subjectId &&
      filters.assessmentTypeId &&
      filters.maxScore &&
      scoreRows.value.some((r) => r.score !== '')
    ),
)

const canSaveExam = computed(
  () =>
    !!(
      filters.examId &&
      filters.examSubjectId &&
      scoreRows.value.some((r) => r.score !== '')
    ),
)

const maxScoreLabel = computed(() => {
  if (mode.value === 'ca') return filters.maxScore || '100'
  const subj = examSubjectOptions.value.find(
    (s) => s.id === filters.examSubjectId,
  )
  return subj?.maxScore ?? '100'
})

async function saveCa() {
  if (!canSaveCa.value) return
  busy.value = true
  formError.value = null
  formOk.value = null
  try {
    const scores = scoreRows.value
      .filter((r) => r.score !== '')
      .map((r) => ({ studentId: r.studentId, score: r.score }))
    const res = await examsApi.bulkUpsertAssessmentScores({
      subjectId: filters.subjectId,
      sessionId: filters.sessionId,
      termId: filters.termId || null,
      assessmentTypeId: filters.assessmentTypeId,
      maxScore: filters.maxScore,
      scores,
    })
    formOk.value = `Saved ${res.count} score${res.count === 1 ? '' : 's'}.`
  } catch (e) {
    formError.value = formatApiError(e)
  } finally {
    busy.value = false
  }
}

async function saveExam() {
  if (!canSaveExam.value || !filters.examId) return
  busy.value = true
  formError.value = null
  formOk.value = null
  try {
    const scores = scoreRows.value
      .filter((r) => r.score !== '')
      .map((r) => ({ studentId: r.studentId, score: r.score }))
    const res = await examsApi.bulkUpsertExamScores(filters.examId, {
      examSubjectId: filters.examSubjectId,
      scores,
    })
    formOk.value = `Saved ${res.count} score${res.count === 1 ? '' : 's'}.`
  } catch (e) {
    formError.value = formatApiError(e)
  } finally {
    busy.value = false
  }
}

function setMode(next: Mode) {
  mode.value = next
}

function clearScores() {
  for (const row of scoreRows.value) row.score = ''
  formOk.value = null
  formError.value = null
}
</script>

<template>
  <div class="space-y-6">
    <VcsPageHeader
      title="Enter Scores"
      description="Continuous assessment and exam scores for the classes you teach."
    />

    <!-- Mode toggle -->
    <div class="inline-flex rounded-lg border border-border-strong bg-surface p-1">
      <button
        type="button"
        class="rounded-md px-4 py-1.5 text-body-sm font-semibold transition"
        :class="
          mode === 'ca'
            ? 'bg-brand-primary text-text-inverse'
            : 'text-text-secondary hover:bg-surface-subtle'
        "
        @click="setMode('ca')"
      >
        Continuous assessment
      </button>
      <button
        type="button"
        class="rounded-md px-4 py-1.5 text-body-sm font-semibold transition"
        :class="
          mode === 'exam'
            ? 'bg-brand-primary text-text-inverse'
            : 'text-text-secondary hover:bg-surface-subtle'
        "
        @click="setMode('exam')"
      >
        Exam
      </button>
    </div>

    <p v-if="loadError" class="rounded-md bg-danger/10 p-3 text-body-sm text-danger">
      {{ loadError }}
    </p>

    <VcsCard v-if="loading" flush>
      <div class="p-6">
        <VcsLoadingState variant="rows" :count="2" label="Loading score entry" />
      </div>
    </VcsCard>

    <div v-else class="space-y-4">
      <!-- Shared filters -->
      <VcsCard>
        <div class="grid grid-cols-1 gap-3 sm:grid-cols-3">
          <VcsSelect
            v-model="filters.sessionId"
            label="Session"
            :options="[
              { label: 'Select session', value: '' },
              ...sessions.map((s) => ({ label: s.name, value: s.id })),
            ]"
          />
          <VcsSelect
            v-model="filters.termId"
            label="Term"
            :options="[
              { label: 'No term', value: '' },
              ...terms.map((t) => ({ label: t.name, value: t.id })),
            ]"
          />
          <VcsSelect
            v-model="filters.classId"
            label="Class"
            :options="[
              { label: 'Select class', value: '' },
              ...classOptions.map((c) => ({
                label: c.className + (c.sectionName ? ' — ' + c.sectionName : ''),
                value: c.classId,
              })),
            ]"
          />
        </div>
      </VcsCard>

      <!-- CA filters -->
      <VcsCard v-if="mode === 'ca'">
        <div class="grid grid-cols-1 gap-3 sm:grid-cols-3">
          <VcsSelect
            v-model="filters.subjectId"
            label="Subject"
            :options="[
              { label: 'Select subject', value: '' },
              ...subjectOptions.map((s) => ({ label: s.subjectName, value: s.subjectId })),
            ]"
          />
          <VcsSelect
            v-model="filters.assessmentTypeId"
            label="Assessment type"
            :options="[
              { label: 'Select assessment type', value: '' },
              ...activeAssessmentTypes.map((t) => ({ label: t.name, value: t.id })),
            ]"
          />
          <VcsInput
            v-model="filters.maxScore"
            label="Max score"
            placeholder="100"
          />
        </div>
      </VcsCard>

      <!-- Exam filters -->
      <VcsCard v-else>
        <div class="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <VcsSelect
            v-model="filters.examId"
            label="Exam"
            :options="[
              { label: 'Select exam', value: '' },
              ...examOptions.map((e) => ({
                label: e.name + ' · ' + e.subjectCount + ' subject(s)',
                value: e.id,
              })),
            ]"
          />
          <VcsSelect
            v-model="filters.examSubjectId"
            label="Exam subject"
            :disabled="!examSubjectOptions.length"
            :options="[
              { label: 'Select exam subject', value: '' },
              ...examSubjectOptions.map((s) => ({
                label: s.subjectName + ' / max ' + s.maxScore,
                value: s.id,
              })),
            ]"
          />
        </div>
      </VcsCard>

      <!-- Score grid -->
      <VcsCard v-if="filters.classId && roster.length">
        <div class="mb-3 flex items-center justify-between gap-3">
          <h2 class="text-h5 text-text-primary">
            Scores
            <span class="text-caption text-text-muted">/ max {{ maxScoreLabel }}</span>
          </h2>
          <VcsButton size="sm" variant="ghost" @click="clearScores">Clear all</VcsButton>
        </div>
        <p v-if="formOk" class="mb-3 text-body-sm text-success">{{ formOk }}</p>
        <p
          v-if="formError"
          class="mb-3 rounded-md bg-danger/10 p-3 text-body-sm text-danger"
        >
          {{ formError }}
        </p>
        <VcsTable>
          <template #caption>Scores</template>
          <template #header>
            <tr>
              <th scope="col">Adm no</th>
              <th scope="col">Student</th>
              <th scope="col">Score</th>
            </tr>
          </template>
          <tr v-for="row in scoreRows" :key="row.studentId">
            <td class="text-text-secondary">{{ row.admissionNumber }}</td>
            <td class="text-text-primary">{{ row.name }}</td>
            <td>
              <input
                v-model="row.score"
                placeholder="—"
                class="h-9 w-24 rounded-md border border-border-strong bg-surface px-2 text-body-sm text-text-primary placeholder:text-text-muted focus:border-brand-primary focus:outline-none focus:ring-2 focus:ring-brand-primary/25"
              >
            </td>
          </tr>
        </VcsTable>
        <div class="mt-4 flex justify-end">
          <VcsButton
            v-if="mode === 'ca'"
            :loading="busy"
            :disabled="busy || !canSaveCa"
            @click="saveCa"
          >
            {{ busy ? 'Saving…' : 'Save scores' }}
          </VcsButton>
          <VcsButton
            v-else
            :loading="busy"
            :disabled="busy || !canSaveExam"
            @click="saveExam"
          >
            {{ busy ? 'Saving…' : 'Save scores' }}
          </VcsButton>
        </div>
      </VcsCard>

      <VcsCard v-else-if="filters.classId && !roster.length" flush>
        <VcsEmptyState
          title="No active students enrolled in this class for the selected session."
        />
      </VcsCard>

      <VcsCard v-else-if="mode === 'ca' && !filters.classId" flush>
        <VcsEmptyState title="Pick a class, subject and assessment type to begin." />
      </VcsCard>
      <VcsCard v-else-if="mode === 'exam' && !filters.classId" flush>
        <VcsEmptyState title="Pick a class and exam to begin." />
      </VcsCard>
    </div>
  </div>
</template>
