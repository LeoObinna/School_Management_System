<script setup lang="ts">
/**
 * Year-end promotion (Student lifecycle).
 *
 * Loads the active cohort for a source session and lets the admin choose
 * promote, repeat, graduate, transfer or skip per student. Target class
 * is optional: promote defaults to the next class by sequence, repeat
 * defaults to the current class.
 */
import { academicsApi } from '~/services/academics'
import { promotionsApi } from '~/services/promotions'
import { formatApiError } from '~/utils/errors'
import type {
  AcademicSession,
  PromotionCandidate,
  PromotionRunResult,
  SchoolClass,
} from '~/shared/types'
import type { PromotionOutcome } from '~/shared/schemas'

definePageMeta({ layout: 'staff', permissions: ['enrollments.update'] })

const sessions = ref<AcademicSession[]>([])
const classes = ref<SchoolClass[]>([])
const fromSessionId = ref('')
const toSessionId = ref('')
const effectiveDate = ref(new Date().toISOString().slice(0, 10))
const candidates = ref<PromotionCandidate[]>([])
const decisions = reactive<Record<string, {
  outcome: PromotionOutcome
  toClassId: string
  notes: string
}>>({})

const loading = ref(false)
const running = ref(false)
const error = ref<string | null>(null)
const result = ref<PromotionRunResult | null>(null)

const sessionOptions = computed(() =>
  sessions.value.map((session) => ({ label: session.name, value: session.id })),
)
const classOptions = computed(() => [
  { label: 'Auto', value: '' },
  ...classes.value.map((klass) => ({ label: klass.name, value: klass.id })),
])
const outcomeOptions: Array<{ label: string; value: PromotionOutcome }> = [
  { label: 'Promote', value: 'promote' },
  { label: 'Repeat', value: 'repeat' },
  { label: 'Graduate', value: 'graduate' },
  { label: 'Transfer out', value: 'transfer' },
  { label: 'Skip', value: 'skip' },
]

onMounted(async () => {
  loading.value = true
  try {
    const [sessionPage, classPage] = await Promise.all([
      academicsApi.listSessions({ perPage: 100 }),
      academicsApi.listClasses({ perPage: 200 }),
    ])
    sessions.value = sessionPage.data
    classes.value = classPage.data
    const current = sessions.value.find((session) => session.isCurrent)
    fromSessionId.value = current?.id ?? sessions.value[0]?.id ?? ''
    const currentIndex = sessions.value.findIndex((s) => s.id === fromSessionId.value)
    toSessionId.value = sessions.value[currentIndex + 1]?.id ?? ''
    if (fromSessionId.value) await loadCandidates()
  } catch (e) {
    error.value = formatApiError(e)
  } finally {
    loading.value = false
  }
})

async function loadCandidates() {
  error.value = null
  result.value = null
  if (!fromSessionId.value) return
  loading.value = true
  try {
    const data = await promotionsApi.candidates(fromSessionId.value)
    candidates.value = data.students
    for (const key of Object.keys(decisions)) delete decisions[key]
    for (const student of data.students) {
      decisions[student.studentId] = { outcome: 'promote', toClassId: '', notes: '' }
    }
  } catch (e) {
    error.value = formatApiError(e)
  } finally {
    loading.value = false
  }
}

async function submit() {
  error.value = null
  result.value = null
  if (!fromSessionId.value || !toSessionId.value) {
    error.value = 'Choose both the source and target session.'
    return
  }
  if (candidates.value.length === 0) {
    error.value = 'There are no active students to process.'
    return
  }
  running.value = true
  try {
    result.value = await promotionsApi.run({
      fromSessionId: fromSessionId.value,
      toSessionId: toSessionId.value,
      effectiveDate: effectiveDate.value,
      students: candidates.value.map((student) => {
        const decision = decisionFor(student.studentId)
        return {
          studentId: student.studentId,
          outcome: decision.outcome,
          toClassId: decision.toClassId || undefined,
          notes: decision.notes.trim() || undefined,
        }
      }),
    })
    await loadCandidates()
  } catch (e) {
    error.value = formatApiError(e)
  } finally {
    running.value = false
  }
}

function decisionFor(studentId: string) {
  return decisions[studentId]!
}
</script>

<template>
  <div class="space-y-6">
    <VcsPageHeader
      title="Year-end promotion"
      description="Move a cohort into the next session. Promote defaults to the next class by sequence; repeat keeps the current class; graduate and transfer use the student-exit workflow."
    />

    <p v-if="error" class="rounded-md bg-danger/10 p-3 text-body-sm text-danger">{{ error }}</p>
    <div v-if="result" class="rounded-md bg-success/10 p-3 text-body-sm text-success">
      {{ result.promoted }} promoted, {{ result.repeated }} repeated,
      {{ result.graduated }} graduated, {{ result.transferred }} transferred,
      {{ result.skipped }} skipped.
    </div>

    <VcsCard>
      <div class="grid grid-cols-1 gap-4 sm:grid-cols-3">
        <VcsSelect
          v-model="fromSessionId"
          label="From session"
          :options="sessionOptions"
          @update:model-value="loadCandidates"
        />
        <VcsSelect v-model="toSessionId" label="To session" :options="sessionOptions" />
        <VcsInput v-model="effectiveDate" label="Effective date" type="date" />
      </div>
      <p class="mt-2 text-xs text-text-muted">
        The target session must differ from the source session. Students without an
        active enrollment in the source session are excluded.
      </p>
    </VcsCard>

    <VcsCard>
      <div class="flex flex-wrap items-center justify-between gap-3">
        <h2 class="text-body font-semibold text-text-primary">
          Cohort ({{ candidates.length }})
        </h2>
        <VcsButton :loading="running" :disabled="loading" @click="submit">
          Run promotion
        </VcsButton>
      </div>

      <p v-if="loading" class="mt-4 text-body-sm text-text-muted">Loading…</p>
      <p v-else-if="candidates.length === 0" class="mt-4 text-body-sm text-text-muted">
        No active students in this session.
      </p>

      <VcsTable v-else class="mt-4">
        <template #header>
          <tr>
            <th>Student</th>
            <th>Current class</th>
            <th>Outcome</th>
            <th>Target class</th>
            <th>Notes</th>
          </tr>
        </template>
        <tr v-for="student in candidates" :key="student.studentId">
          <td>
            <p class="font-medium">{{ student.firstName }} {{ student.lastName }}</p>
            <p class="text-caption text-text-muted">{{ student.admissionNumber }}</p>
          </td>
          <td>
            {{ student.className }}
            <span v-if="student.sectionName" class="text-text-muted">
              · {{ student.sectionName }}
            </span>
          </td>
          <td>
            <VcsSelect
              v-model="decisionFor(student.studentId).outcome"
              :options="outcomeOptions"
              label=""
            />
          </td>
          <td>
            <VcsSelect
              v-model="decisionFor(student.studentId).toClassId"
              :options="classOptions"
              label=""
              :disabled="decisionFor(student.studentId).outcome === 'graduate' ||
                decisionFor(student.studentId).outcome === 'transfer' ||
                decisionFor(student.studentId).outcome === 'skip'"
            />
          </td>
          <td>
            <VcsInput
              v-model="decisionFor(student.studentId).notes"
              label=""
              placeholder="Optional"
            />
          </td>
        </tr>
      </VcsTable>
    </VcsCard>
  </div>
</template>
