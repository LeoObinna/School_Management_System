<script setup lang="ts">
import { parentsApi } from '~/services/parents'
import { scheduleApi } from '~/services/schedule'
import { formatApiError } from '~/utils/errors'
import type {
  ParentChildSummary,
  TimetableEntryDetail,
  Weekday,
} from '~/shared/types'

definePageMeta({ layout: 'portal', permissions: ['timetable.view'] })

const WEEKDAYS: Weekday[] = [
  'monday',
  'tuesday',
  'wednesday',
  'thursday',
  'friday',
  'saturday',
]

const children = ref<ParentChildSummary[]>([])
const selectedId = ref('')
const entries = ref<TimetableEntryDetail[]>([])
const loading = ref(true)
const listLoading = ref(false)
const error = ref<string | null>(null)

const selectedChild = computed(
  () => children.value.find((child) => child.studentId === selectedId.value) ?? null,
)

const grouped = computed(() =>
  WEEKDAYS.map((day) => ({
    day,
    entries: entries.value.filter((entry) => entry.weekday === day),
  })).filter((group) => group.entries.length > 0),
)

function fullName(child: ParentChildSummary): string {
  return [child.firstName, child.otherNames, child.lastName]
    .filter(Boolean)
    .join(' ')
}

function formatTime(value: string): string {
  return value.slice(0, 5)
}

async function loadTimetable() {
  if (!selectedId.value) {
    entries.value = []
    return
  }
  listLoading.value = true
  error.value = null
  try {
    const result = await scheduleApi.listChildTimetable(selectedId.value)
    entries.value = result.data
  } catch (e) {
    error.value = formatApiError(e)
  } finally {
    listLoading.value = false
  }
}

watch(selectedId, loadTimetable)

onMounted(async () => {
  try {
    const result = await parentsApi.listMyChildren()
    children.value = result.data
    selectedId.value = children.value[0]?.studentId ?? ''
    if (selectedId.value) await loadTimetable()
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
      title="Schedule"
      description="Weekly timetable for the selected child."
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
      label="Loading schedule"
    />

    <VcsCard v-else-if="error">
      <div class="flex flex-wrap items-center justify-between gap-3 text-body-sm text-danger" role="alert">
        <p>{{ error }}</p>
        <VcsButton size="sm" variant="secondary" @click="loadTimetable">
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
      Loading timetable…
    </p>

    <VcsCard v-else-if="grouped.length === 0" flush>
      <VcsEmptyState
        :title="`No timetable for ${selectedChild ? fullName(selectedChild) : 'this child'} yet`"
        description="The class timetable will appear here once it has been published."
      />
    </VcsCard>

    <div v-else class="space-y-4">
      <VcsCard
        v-for="group in grouped"
        :key="group.day"
        :title="group.day.charAt(0).toUpperCase() + group.day.slice(1)"
        flush
      >
        <VcsTable>
          <template #caption>{{ group.day }} timetable</template>
          <template #header>
            <tr>
              <th scope="col">Time</th>
              <th scope="col">Subject</th>
              <th scope="col">Teacher</th>
              <th scope="col">Room</th>
            </tr>
          </template>
          <tr v-for="entry in group.entries" :key="entry.id">
            <td class="whitespace-nowrap text-text-secondary">
              {{ formatTime(entry.startTime) }}–{{ formatTime(entry.endTime) }}
            </td>
            <td class="font-medium text-text-primary">{{ entry.subjectName }}</td>
            <td class="text-text-secondary">{{ entry.teacherName }}</td>
            <td class="text-text-secondary">{{ entry.room ?? '—' }}</td>
          </tr>
        </VcsTable>
      </VcsCard>
    </div>
  </div>
</template>
