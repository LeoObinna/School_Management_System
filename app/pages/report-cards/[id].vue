<script setup lang="ts">
import { examsApi } from '~/services/exams'
import { schoolSettingsApi } from '~/services/school-settings'
import { useAuthStore } from '~/stores/auth'
import { formatApiError } from '~/utils/errors'
import type { ReportCardDetail, SchoolPublicSettings } from '~/shared/types'

definePageMeta({ layout: false, permissions: ['report_cards.view'] })

const route = useRoute()
const router = useRouter()
const auth = useAuthStore()
const card = ref<ReportCardDetail | null>(null)
const school = ref<SchoolPublicSettings | null>(null)
const loading = ref(true)
const error = ref<string | null>(null)
const working = ref(false)

const canGenerate = computed(() => auth.can('report_cards.generate'))
const canPublish = computed(() => auth.can('report_cards.publish'))

const cardId = computed(() => String(route.params.id))
const pdfUrl = computed(() => `/api/v1/report-cards/${cardId.value}/pdf`)
const logoUrl = computed(() =>
  school.value?.logoKey ? schoolSettingsApi.logoUrl() : null,
)

useHead(() => ({
  title: card.value
    ? `${card.value.studentName} · Report card v${card.value.version}`
    : 'Report card',
}))

async function loadCard() {
  loading.value = true
  error.value = null
  try {
    card.value = await examsApi.getReportCard(cardId.value)
  } catch (e) {
    card.value = null
    error.value = formatApiError(e)
  } finally {
    loading.value = false
  }
}

function formatDate(value: string | null | undefined): string {
  if (!value) return '—'
  const date = new Date(value)
  return Number.isNaN(date.getTime())
    ? value
    : date.toLocaleDateString('en-NG', {
        day: 'numeric',
        month: 'long',
        year: 'numeric',
      })
}

function scoreTotal(
  scores: Array<{ score: string; maxScore: string }>,
): string {
  if (scores.length === 0) return '—'
  const score = scores.reduce(
    (total, row) => total + Math.round(Number(row.score) * 100),
    0,
  ) / 100
  const maxScore = scores.reduce(
    (total, row) => total + Math.round(Number(row.maxScore) * 100),
    0,
  ) / 100
  return `${score} / ${maxScore}`
}

function printCard() {
  window.print()
}

async function runAction(action: () => Promise<ReportCardDetail>) {
  working.value = true
  error.value = null
  try {
    card.value = await action()
  } catch (e) {
    error.value = formatApiError(e)
  } finally {
    working.value = false
  }
}

function submitForApproval() {
  return runAction(() => examsApi.submitReportCardForApproval(cardId.value))
}

function approveCard() {
  return runAction(() => examsApi.approveReportCard(cardId.value))
}

function publishCard() {
  return runAction(() => examsApi.publishReportCard(cardId.value))
}

onMounted(() => {
  void loadCard()
  schoolSettingsApi
    .getPublic()
    .then((settings) => {
      school.value = settings
    })
    .catch(() => {
      school.value = null
    })
})
</script>

<template>
  <div class="report-page min-h-screen bg-surface-subtle px-3 py-6 sm:px-6 sm:py-8">
    <div class="print-hidden mx-auto mb-4 flex max-w-4xl flex-wrap items-center justify-between gap-3">
      <VcsButton variant="ghost" size="sm" @click="router.back()">
        ← Back
      </VcsButton>
      <div v-if="card && !card.heldForUnpaid" class="flex flex-wrap gap-2">
        <VcsButton
          v-if="card.status === 'draft' && canGenerate"
          size="sm"
          :disabled="working"
          @click="submitForApproval"
        >
          Submit for approval
        </VcsButton>
        <VcsButton
          v-if="card.status === 'submitted' && canPublish"
          size="sm"
          :disabled="working"
          @click="approveCard"
        >
          Approve
        </VcsButton>
        <VcsButton
          v-if="card.status === 'approved' && canPublish"
          size="sm"
          :disabled="working"
          @click="publishCard"
        >
          Publish
        </VcsButton>
        <VcsButton variant="secondary" size="sm" @click="printCard">
          Print
        </VcsButton>
        <VcsButton v-if="card.objectKey" :href="pdfUrl" size="sm" download>
          Download PDF
        </VcsButton>
      </div>
    </div>

    <VcsCard v-if="loading" class="print-hidden mx-auto max-w-4xl" flush>
      <div class="p-6">
        <VcsLoadingState variant="rows" :count="5" label="Loading report card" />
      </div>
    </VcsCard>

    <VcsCard v-else-if="error" class="print-hidden mx-auto max-w-4xl">
      <p class="text-body-sm text-danger" role="alert">{{ error }}</p>
      <VcsButton class="mt-4" variant="secondary" size="sm" @click="loadCard">
        Retry
      </VcsButton>
    </VcsCard>

    <main
      v-else-if="card"
      class="report-sheet mx-auto max-w-4xl border border-border-default bg-surface p-5 shadow-sm sm:p-8"
    >
      <header class="flex flex-wrap items-center justify-between gap-4 border-b-2 border-brand-primary pb-5">
        <div class="flex min-w-0 items-center gap-3">
          <img
            v-if="logoUrl"
            :src="logoUrl"
            :alt="`${school?.name ?? 'School'} logo`"
            class="h-14 w-14 shrink-0 rounded-full object-cover"
          >
          <div>
            <h1 class="font-display text-2xl font-semibold text-brand-primary">
              {{ school?.name ?? 'Victorious Children School' }}
            </h1>
            <p class="mt-1 text-body-sm text-text-secondary">Student report card</p>
          </div>
        </div>
        <div class="print-hidden flex flex-wrap items-center gap-2">
          <VcsStatusBadge :status="card.status" />
          <VcsBadge v-if="card.archivedAt" tone="neutral">Archived</VcsBadge>
        </div>
      </header>

      <section class="mt-6 grid gap-4 text-body-sm sm:grid-cols-2">
        <dl class="space-y-2">
          <div class="flex gap-2">
            <dt class="w-32 shrink-0 text-text-muted">Student</dt>
            <dd class="font-medium text-text-primary">{{ card.studentName }}</dd>
          </div>
          <div class="flex gap-2">
            <dt class="w-32 shrink-0 text-text-muted">Admission no.</dt>
            <dd class="text-text-primary">{{ card.admissionNumber }}</dd>
          </div>
          <div class="flex gap-2">
            <dt class="w-32 shrink-0 text-text-muted">Class</dt>
            <dd class="text-text-primary">
              {{ card.className }}<template v-if="card.sectionName"> · {{ card.sectionName }}</template>
            </dd>
          </div>
        </dl>
        <dl class="space-y-2">
          <div class="flex gap-2">
            <dt class="w-32 shrink-0 text-text-muted">Session</dt>
            <dd class="text-text-primary">{{ card.sessionName }}</dd>
          </div>
          <div class="flex gap-2">
            <dt class="w-32 shrink-0 text-text-muted">Term</dt>
            <dd class="text-text-primary">{{ card.termName ?? '—' }}</dd>
          </div>
          <div class="flex gap-2">
            <dt class="w-32 shrink-0 text-text-muted">Version</dt>
            <dd class="text-text-primary">{{ card.version }}</dd>
          </div>
        </dl>
      </section>

      <section
        v-if="card.heldForUnpaid"
        class="mt-8 rounded-lg border border-warning/40 bg-warning/10 p-6 text-center"
        role="note"
      >
        <h2 class="text-h5 text-text-primary">Report card held</h2>
        <p class="mt-2 text-body-sm text-text-secondary">
          Grades, printing, and PDF download are unavailable until the outstanding
          school fees are cleared. Please contact the school office for assistance.
        </p>
      </section>

      <template v-else>
        <dl class="mt-6 grid grid-cols-2 gap-3 rounded-lg bg-surface-subtle p-4 text-center sm:grid-cols-4">
          <div>
            <dt class="text-caption text-text-muted">Total score</dt>
            <dd class="mt-1 text-lg font-semibold text-text-primary">
              {{ card.totalScore ?? '—' }}
            </dd>
          </div>
          <div>
            <dt class="text-caption text-text-muted">Average</dt>
            <dd class="mt-1 text-lg font-semibold text-text-primary">
              {{ card.averageScore ?? '—' }}<template v-if="card.averageScore">%</template>
            </dd>
          </div>
          <div>
            <dt class="text-caption text-text-muted">Overall grade</dt>
            <dd class="mt-1 text-lg font-semibold text-text-primary">
              {{ card.overallGrade ?? '—' }}
            </dd>
          </div>
          <div v-if="card.position">
            <dt class="text-caption text-text-muted">Position</dt>
            <dd class="mt-1 text-lg font-semibold text-text-primary">
              {{ card.position }}<template v-if="card.positionOutOf"> / {{ card.positionOutOf }}</template>
            </dd>
          </div>
        </dl>

        <section class="mt-7">
          <h2 class="text-h5 text-text-primary">Subject results</h2>
          <div class="mt-3 overflow-x-auto">
            <table class="report-table w-full border-collapse text-left text-body-sm">
              <thead>
                <tr>
                  <th scope="col">Subject</th>
                  <th scope="col">Assessment</th>
                  <th scope="col">Exam</th>
                  <th scope="col">Total</th>
                  <th scope="col">%</th>
                  <th scope="col">Grade</th>
                </tr>
              </thead>
              <tbody>
                <tr v-for="subject in card.subjectResults" :key="subject.subjectId">
                  <td>
                    <span class="font-medium">{{ subject.subjectName }}</span>
                    <span v-if="subject.subjectCode" class="block text-caption text-text-muted">
                      {{ subject.subjectCode }}
                    </span>
                  </td>
                  <td>{{ scoreTotal(subject.assessmentScores) }}</td>
                  <td>{{ scoreTotal(subject.examScores) }}</td>
                  <td>{{ subject.totalScore }} / {{ subject.maxScore }}</td>
                  <td>{{ subject.percentage }}%</td>
                  <td class="font-medium">{{ subject.grade ?? '—' }}</td>
                </tr>
              </tbody>
            </table>
          </div>
          <p v-if="card.subjectResults.length === 0" class="mt-3 text-body-sm text-text-muted">
            No subject results are available for this report card.
          </p>
        </section>

        <section class="mt-7 grid gap-5 text-body-sm sm:grid-cols-2">
          <div v-if="card.attendanceSummary" class="sm:col-span-2">
            <h2 class="font-semibold text-text-primary">Attendance</h2>
            <p class="mt-1 whitespace-pre-wrap text-text-secondary">{{ card.attendanceSummary }}</p>
          </div>
          <div>
            <h2 class="font-semibold text-text-primary">Class teacher's remark</h2>
            <p class="mt-1 whitespace-pre-wrap text-text-secondary">{{ card.teacherRemark ?? '—' }}</p>
          </div>
          <div>
            <h2 class="font-semibold text-text-primary">Principal's remark</h2>
            <p class="mt-1 whitespace-pre-wrap text-text-secondary">{{ card.principalRemark ?? '—' }}</p>
          </div>
        </section>

        <section class="mt-12 grid grid-cols-2 gap-8 text-center text-body-sm">
          <div>
            <div class="signature-line border-b border-text-primary pt-8" />
            <p class="mt-2 text-text-secondary">Class teacher's signature</p>
          </div>
          <div>
            <div class="signature-line border-b border-text-primary pt-8" />
            <p class="mt-2 text-text-secondary">Principal's signature</p>
          </div>
        </section>
      </template>

      <footer class="mt-10 border-t border-border-default pt-3 text-caption text-text-muted">
        <p>
          Version {{ card.version }} · {{ card.status }}
          <template v-if="card.archivedAt"> · Archived {{ formatDate(card.archivedAt) }}</template>
        </p>
        <p class="mt-1">Generated {{ formatDate(card.createdAt) }}</p>
      </footer>
    </main>
  </div>
</template>

<style scoped>
.report-table th,
.report-table td {
  border-bottom: 1px solid var(--color-border-default);
  padding: 0.65rem 0.5rem;
  vertical-align: top;
}

.report-table th {
  color: var(--color-text-secondary);
  font-size: 0.75rem;
  font-weight: 600;
}

@page {
  size: A4;
  margin: 14mm;
}

@media print {
  .print-hidden {
    display: none !important;
  }

  .report-page {
    background: white;
    padding: 0;
  }

  .report-sheet {
    max-width: none;
    border: 0;
    padding: 0;
    box-shadow: none;
  }

  .report-table {
    page-break-inside: auto;
  }

  .report-table tr,
  .signature-line {
    page-break-inside: avoid;
  }
}
</style>
