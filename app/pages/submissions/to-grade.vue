<script setup lang="ts">
/**
 * Teacher self-service: submissions to grade (README §17, Phase 7).
 * Lists the caller's assignments that still have at least one
 * submission awaiting review (status submitted/late by default).
 * Each row links to the existing /assignments/[id] grading view.
 */
import { teachersApi } from '~/services/teachers'
import { formatApiError } from '~/utils/errors'
import type { TeacherAssignmentToGradeRow } from '~/shared/types'

definePageMeta({ layout: 'staff', permissions: ['submissions.view'] })

useHead({ title: 'Submissions to Grade — Teacher' })

const router = useRouter()

const loading = ref(true)
const loadError = ref<string | null>(null)
const rows = ref<TeacherAssignmentToGradeRow[]>([])

async function load() {
  loading.value = true
  loadError.value = null
  try {
    const res = await teachersApi.listSubmissionsToGrade()
    rows.value = res.data
  } catch (e) {
    loadError.value = formatApiError(e)
  } finally {
    loading.value = false
  }
}

function formatDue(value: string | null) {
  if (!value) return 'No due date'
  return new Date(value).toLocaleString(undefined, {
    dateStyle: 'medium',
    timeStyle: 'short',
  })
}

function openAssignment(id: string) {
  void router.push(`/assignments/${id}`)
}

onMounted(load)
</script>

<template>
  <div class="space-y-6">
    <VcsPageHeader
      title="Submissions to Grade"
      description="Assignments you own with at least one submission awaiting review."
    />

    <div
      v-if="loadError"
      class="flex flex-wrap items-center justify-between gap-3 rounded-md bg-danger/10 p-4 text-body-sm text-danger"
    >
      <span>{{ loadError }}</span>
      <VcsButton size="sm" variant="ghost" @click="load">Retry</VcsButton>
    </div>

    <VcsCard v-if="loading" flush>
      <div class="p-6">
        <VcsLoadingState variant="rows" :count="3" label="Loading your queue" />
      </div>
    </VcsCard>
    <VcsCard v-else-if="!rows.length" flush>
      <VcsEmptyState title="You have no submissions waiting to be graded." />
    </VcsCard>
    <VcsTable v-else>
      <template #caption>Submissions to grade</template>
      <template #header>
        <tr>
          <th scope="col">Assignment</th>
          <th scope="col">Class</th>
          <th scope="col">Section</th>
          <th scope="col">Subject</th>
          <th scope="col">Due</th>
          <th scope="col" class="text-right">Pending</th>
        </tr>
      </template>
      <tr
        v-for="row in rows"
        :key="row.assignmentId"
        class="cursor-pointer"
        @click="openAssignment(row.assignmentId)"
      >
        <td class="font-medium text-text-primary">{{ row.title }}</td>
        <td class="text-text-secondary">{{ row.className }}</td>
        <td class="text-text-secondary">{{ row.sectionName || '—' }}</td>
        <td class="text-text-secondary">{{ row.subjectName }}</td>
        <td class="text-text-secondary">{{ formatDue(row.dueDate) }}</td>
        <td class="text-right">
          <VcsBadge tone="warning">{{ row.pendingCount }}</VcsBadge>
        </td>
      </tr>
    </VcsTable>
  </div>
</template>
