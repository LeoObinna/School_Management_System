<script setup lang="ts">
import { peopleApi } from '~/services/people'
import { formatApiError } from '~/utils/errors'
import type { StudentTranscript } from '~/shared/types'

definePageMeta({ layout: 'staff', permissions: ['report_cards.view'] })

const route = useRoute()
const studentId = computed(() =>
  typeof route.params.id === 'string' ? route.params.id : '',
)

const loading = ref(true)
const error = ref<string | null>(null)
const transcript = ref<StudentTranscript | null>(null)

async function load() {
  loading.value = true
  error.value = null
  try {
    transcript.value = await peopleApi.getTranscript(studentId.value)
  } catch (e) {
    error.value = formatApiError(e)
  } finally {
    loading.value = false
  }
}

onMounted(load)

function fmt(value: number | null): string {
  return value === null ? '—' : value.toFixed(2)
}

function printPage() {
  window.print()
}
</script>

<template>
  <div class="space-y-6">
    <VcsPageHeader
      title="Academic transcript"
      :description="
        transcript
          ? `${transcript.student.firstName} ${transcript.student.lastName} · ${transcript.student.admissionNumber}`
          : 'Multi-session academic record'
      "
    >
      <template #breadcrumb>
        <NuxtLink
          :to="`/students/${studentId}`"
          class="text-body-sm text-brand-primary hover:underline"
        >
          ← Back to student
        </NuxtLink>
      </template>
      <template #actions>
        <VcsButton variant="secondary" @click="printPage">Print</VcsButton>
      </template>
    </VcsPageHeader>

    <p v-if="error" class="rounded-md bg-danger/10 p-3 text-body-sm text-danger">
      {{ error }}
    </p>

    <VcsLoadingState v-if="loading" variant="text" :count="6" />

    <template v-else-if="transcript">
      <VcsCard>
        <div class="flex flex-wrap justify-between gap-3">
          <div class="text-body-sm text-text-secondary">
            <p class="font-semibold text-text-primary">
              {{ transcript.student.firstName }} {{ transcript.student.lastName }}
            </p>
            <p>Admission no. {{ transcript.student.admissionNumber }}</p>
            <p v-if="transcript.student.currentClassName">
              Current class: {{ transcript.student.currentClassName }}
            </p>
          </div>
          <div class="text-right text-body-sm text-text-secondary">
            <p>Cumulative average</p>
            <p class="text-heading-3 font-semibold text-text-primary">
              {{ fmt(transcript.cumulativeAverage) }}
            </p>
            <p class="text-caption">
              Generated {{ new Date(transcript.generatedAt).toLocaleString('en-NG') }}
            </p>
          </div>
        </div>
      </VcsCard>

      <VcsCard v-for="(term, i) in transcript.terms" :key="i">
        <div class="flex flex-wrap items-baseline justify-between gap-2">
          <h2 class="text-h5 text-text-primary">
            {{ term.sessionName }} · {{ term.termName }}
          </h2>
          <p class="text-body-sm text-text-secondary">
            {{ term.className }} · Average
            <span class="font-semibold text-text-primary">{{ fmt(term.average) }}</span>
          </p>
        </div>
        <VcsTable class="mt-3">
          <template #header>
            <tr>
              <th scope="col">Subject</th>
              <th scope="col">Code</th>
              <th scope="col">Score</th>
              <th scope="col">Max</th>
              <th scope="col">Grade</th>
            </tr>
          </template>
          <tr v-for="subject in term.subjects" :key="subject.subjectId">
            <td>{{ subject.subjectName }}</td>
            <td>{{ subject.subjectCode ?? '—' }}</td>
            <td>{{ fmt(subject.score) }}</td>
            <td>{{ fmt(subject.maxScore) }}</td>
            <td>{{ subject.grade ?? '—' }}</td>
          </tr>
        </VcsTable>
      </VcsCard>

      <VcsEmptyState
        v-if="transcript.terms.length === 0"
        title="No results recorded"
        description="Published exam scores will appear here once entered."
      />
    </template>
  </div>
</template>
