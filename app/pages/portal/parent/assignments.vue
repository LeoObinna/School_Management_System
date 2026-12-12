<script setup lang="ts">
import { assignmentsApi } from '~/services/assignments'
import { parentsApi } from '~/services/parents'
import { formatApiError } from '~/utils/errors'
import type { AssignmentListItem, ParentChildSummary } from '~/shared/types'

definePageMeta({ layout: 'portal', permissions: ['assignments.view'] })

const children = ref<ParentChildSummary[]>([])
const selectedId = ref('')
const assignments = ref<AssignmentListItem[]>([])
const loading = ref(true)
const listLoading = ref(false)
const error = ref<string | null>(null)

const selectedChild = computed(
  () => children.value.find((child) => child.studentId === selectedId.value) ?? null,
)

function fullName(child: ParentChildSummary): string {
  return [child.firstName, child.otherNames, child.lastName]
    .filter(Boolean)
    .join(' ')
}

function formatDate(value: string | null): string {
  if (!value) return 'No due date'
  const date = new Date(value)
  return Number.isNaN(date.getTime())
    ? value
    : date.toLocaleDateString('en-NG', {
        day: 'numeric',
        month: 'short',
        year: 'numeric',
      })
}

function isOverdue(assignment: AssignmentListItem): boolean {
  if (assignment.mySubmission || !assignment.dueDate) return false
  const due = new Date(assignment.dueDate).getTime()
  return Number.isFinite(due) && due < Date.now()
}

function statusOf(assignment: AssignmentListItem): string {
  if (assignment.mySubmission) return assignment.mySubmission.status
  return isOverdue(assignment) ? 'overdue' : 'pending'
}

async function loadAssignments() {
  if (!selectedId.value) {
    assignments.value = []
    return
  }
  listLoading.value = true
  error.value = null
  try {
    const result = await assignmentsApi.listForChild(selectedId.value)
    assignments.value = result.data
  } catch (e) {
    error.value = formatApiError(e)
  } finally {
    listLoading.value = false
  }
}

watch(selectedId, loadAssignments)

onMounted(async () => {
  try {
    const result = await parentsApi.listMyChildren()
    children.value = result.data
    selectedId.value = children.value[0]?.studentId ?? ''
    if (selectedId.value) await loadAssignments()
  } catch (e) {
    error.value = formatApiError(e)
  } finally {
    loading.value = false
  }
})
</script>

<template>
  <div class="space-y-6">
    <VcsPageHeader
      title="Work assignments"
      description="Published assignments for your children and how each one was submitted."
    >
      <template #actions>
        <label v-if="children.length > 1" class="text-body-sm">
          <span class="mr-2 text-text-muted">Child</span>
          <select
            v-model="selectedId"
            class="h-11 rounded-md border border-border-strong bg-surface px-3.5 text-body-sm text-text-primary"
          >
            <option
              v-for="child in children"
              :key="child.studentId"
              :value="child.studentId"
            >
              {{ fullName(child) }}
            </option>
          </select>
        </label>
      </template>
    </VcsPageHeader>

    <VcsLoadingState
      v-if="loading"
      variant="cards"
      :count="3"
      label="Loading assignments"
    />

    <VcsCard v-else-if="error">
      <div class="flex flex-wrap items-center justify-between gap-3 text-body-sm text-danger" role="alert">
        <p>{{ error }}</p>
        <VcsButton size="sm" variant="secondary" @click="loadAssignments">
          Retry
        </VcsButton>
      </div>
    </VcsCard>

    <VcsCard v-else-if="children.length === 0" flush>
      <VcsEmptyState
        title="No children linked"
        description="No children are linked to your account yet."
      />
    </VcsCard>

    <p v-else-if="listLoading" class="text-body-sm text-text-muted" role="status">
      Loading assignments…
    </p>

    <VcsCard v-else-if="assignments.length === 0" flush>
      <VcsEmptyState
        :title="`No published assignments for ${selectedChild ? fullName(selectedChild) : 'this child'}`"
        description="New work appears here as soon as the class teacher publishes it."
      />
    </VcsCard>

    <ul v-else class="space-y-4">
      <li v-for="assignment in assignments" :key="assignment.id">
        <VcsCard flush>
          <div class="p-6">
            <div class="flex flex-wrap items-start justify-between gap-3">
              <div>
                <p class="text-caption uppercase tracking-wide text-text-muted">
                  {{ assignment.subjectName }}
                </p>
                <h2 class="mt-1 text-h5 text-text-primary">
                  {{ assignment.title }}
                </h2>
                <p class="mt-1 text-body-sm text-text-secondary">
                  {{ assignment.className }}
                  <template v-if="assignment.sectionName"> · {{ assignment.sectionName }}</template>
                  · {{ assignment.teacherName }}
                </p>
              </div>
              <VcsStatusBadge :status="statusOf(assignment)" />
            </div>

            <dl class="mt-5 grid gap-4 sm:grid-cols-3">
              <div>
                <dt class="text-caption uppercase tracking-wide text-text-muted">Due</dt>
                <dd class="mt-1 text-body-sm font-medium text-text-primary">
                  {{ formatDate(assignment.dueDate) }}
                </dd>
              </div>
              <div>
                <dt class="text-caption uppercase tracking-wide text-text-muted">Max score</dt>
                <dd class="mt-1 text-body-sm font-medium text-text-primary">
                  {{ assignment.maxScore }}
                </dd>
              </div>
              <div>
                <dt class="text-caption uppercase tracking-wide text-text-muted">Score</dt>
                <dd class="mt-1 text-body-sm font-medium text-text-primary">
                  {{ assignment.mySubmission?.score ?? '—' }}
                </dd>
              </div>
            </dl>

            <p
              v-if="assignment.instructions"
              class="mt-5 whitespace-pre-line border-t border-border-default pt-4 text-body-sm text-text-secondary"
            >
              {{ assignment.instructions }}
            </p>
            <p
              v-if="assignment.mySubmission?.feedback"
              class="mt-3 rounded-md bg-surface-subtle p-3 text-body-sm text-text-secondary"
            >
              Teacher feedback: {{ assignment.mySubmission.feedback }}
            </p>
          </div>
        </VcsCard>
      </li>
    </ul>
  </div>
</template>
