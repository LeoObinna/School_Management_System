<script setup lang="ts">
import { useAuthStore } from '~/stores/auth'
import { academicsApi } from '~/services/academics'
import { peopleApi } from '~/services/people'
import { scheduleApi } from '~/services/schedule'
import { formatApiError } from '~/utils/errors'
import { WEEKDAYS } from '~/shared/schemas'
import type {
  AcademicSession,
  SchoolClass,
  Section,
  Subject,
  Teacher,
  TimetableEntryDetail,
  Term,
  Weekday,
} from '~/shared/types'

definePageMeta({ layout: 'staff', permissions: ['timetable.view'] })

const auth = useAuthStore()
const canManage = computed(() => auth.can('timetable.manage'))

const loading = ref(false)
const loadError = ref<string | null>(null)
const entries = ref<TimetableEntryDetail[]>([])

const sessions = ref<AcademicSession[]>([])
const terms = ref<Term[]>([])
const classes = ref<SchoolClass[]>([])
const sections = ref<Section[]>([])
const subjects = ref<Subject[]>([])
const teachers = ref<Teacher[]>([])

const sessionId = ref('')
const classId = ref('')
const teacherId = ref('')

const WEEKDAY_LABELS: Record<Weekday, string> = {
  monday: 'Monday',
  tuesday: 'Tuesday',
  wednesday: 'Wednesday',
  thursday: 'Thursday',
  friday: 'Friday',
  saturday: 'Saturday',
  sunday: 'Sunday',
}

const sessionFilterOptions = computed(() =>
  sessions.value.map((s) => ({ label: s.name, value: s.id })),
)
const classFilterOptions = computed(() => [
  { label: 'All classes', value: '' },
  ...classes.value.map((c) => ({ label: c.name, value: c.id })),
])
const teacherFilterOptions = computed(() => [
  { label: 'All teachers', value: '' },
  ...teachers.value.map((t) => ({
    label: `${t.firstName} ${t.lastName}`,
    value: t.id,
  })),
])
const formSessionOptions = computed(() =>
  sessions.value.map((s) => ({ label: s.name, value: s.id })),
)
const formTermOptions = computed(() => [
  { label: 'Whole session', value: '' },
  ...terms.value.map((t) => ({ label: t.name, value: t.id })),
])
const formClassOptions = computed(() =>
  classes.value.map((c) => ({ label: c.name, value: c.id })),
)
const formSectionOptions = computed(() => [
  { label: 'Whole class', value: '' },
  ...sections.value.map((sec) => ({ label: sec.name, value: sec.id })),
])
const formSubjectOptions = computed(() =>
  subjects.value.map((s) => ({ label: s.name, value: s.id })),
)
const formTeacherOptions = computed(() =>
  teachers.value.map((t) => ({
    label: `${t.firstName} ${t.lastName}`,
    value: t.id,
  })),
)
const weekdayOptions = computed(() =>
  WEEKDAYS.map((d) => ({ label: WEEKDAY_LABELS[d], value: d })),
)

async function loadBase() {
  const [sessPage, classPage, subjectPage, teacherPage] = await Promise.all([
    academicsApi.listSessions({ perPage: 100 }),
    academicsApi.listClasses({ perPage: 100, isActive: true }),
    academicsApi.listSubjects({ perPage: 100, isActive: true }),
    peopleApi.listTeachers({ perPage: 100, isActive: true }),
  ])
  sessions.value = sessPage.data
  classes.value = classPage.data
  subjects.value = subjectPage.data
  teachers.value = teacherPage.data
  sessionId.value = sessions.value.find((s) => s.isCurrent)?.id ?? sessions.value[0]?.id ?? ''
  await Promise.all([loadTerms(), loadEntries()])
}

async function loadTerms() {
  terms.value = []
  if (!sessionId.value) {
    return
  }
  const page = await academicsApi.listTerms({ sessionId: sessionId.value, perPage: 50 })
  terms.value = page.data
}

async function loadEntries() {
  loading.value = true
  loadError.value = null
  try {
    const res = await scheduleApi.listTimetable({
      perPage: 100,
      sessionId: sessionId.value || undefined,
      classId: classId.value || undefined,
      teacherId: teacherId.value || undefined,
    })
    entries.value = res.data
  } catch (e) {
    loadError.value = formatApiError(e)
  } finally {
    loading.value = false
  }
}

watch(sessionId, async () => {
  await loadTerms()
  await loadEntries()
})

const byWeekday = computed<Record<Weekday, TimetableEntryDetail[]>>(() => {
  const grouped = Object.fromEntries(WEEKDAYS.map((d) => [d, [] as TimetableEntryDetail[]])) as Record<Weekday, TimetableEntryDetail[]>
  for (const entry of entries.value) {
    grouped[entry.weekday].push(entry)
  }
  for (const day of WEEKDAYS) {
    grouped[day].sort((a, b) => a.startTime.localeCompare(b.startTime))
  }
  return grouped
})

// --- Create / edit modal ---------------------------------------------------
const modalOpen = ref(false)
const editing = ref<TimetableEntryDetail | null>(null)
const saving = ref(false)
const formError = ref<string | null>(null)
const form = reactive({
  sessionId: '',
  termId: '',
  classId: '',
  sectionId: '',
  subjectId: '',
  teacherId: '',
  room: '',
  weekday: 'monday' as Weekday,
  startTime: '08:00',
  endTime: '08:45',
})

watch(
  () => form.classId,
  async (id) => {
    // Do not clear form.sectionId here: programmatic prefills (edit)
    // set both together. Manual changes clear it via @change instead.
    if (!id) {
      sections.value = []
      return
    }
    try {
      const detail = await academicsApi.getClass(id)
      sections.value = detail.sections
    } catch {
      /* optional */
    }
  },
)

function openCreate() {
  editing.value = null
  formError.value = null
  Object.assign(form, {
    sessionId: sessionId.value || sessions.value[0]?.id || '',
    termId: '',
    classId: classId.value || '',
    sectionId: '',
    subjectId: '',
    teacherId: '',
    room: '',
    weekday: 'monday',
    startTime: '08:00',
    endTime: '08:45',
  })
  modalOpen.value = true
}

function openEdit(entry: TimetableEntryDetail) {
  editing.value = entry
  formError.value = null
  Object.assign(form, {
    sessionId: entry.sessionId,
    termId: entry.termId ?? '',
    classId: entry.classId,
    sectionId: entry.sectionId ?? '',
    subjectId: entry.subjectId,
    teacherId: entry.teacherId,
    room: entry.room ?? '',
    weekday: entry.weekday,
    startTime: entry.startTime.slice(0, 5),
    endTime: entry.endTime.slice(0, 5),
  })
  modalOpen.value = true
}

async function submit() {
  saving.value = true
  formError.value = null
  try {
    const body = {
      sessionId: form.sessionId,
      classId: form.classId,
      subjectId: form.subjectId,
      teacherId: form.teacherId,
      weekday: form.weekday,
      startTime: form.startTime,
      endTime: form.endTime,
      ...(form.termId ? { termId: form.termId } : { termId: null }),
      ...(form.sectionId ? { sectionId: form.sectionId } : { sectionId: null }),
      ...(form.room ? { room: form.room } : { room: null }),
    }
    if (editing.value) {
      await scheduleApi.updateTimetableEntry(editing.value.id, body)
    } else {
      await scheduleApi.createTimetableEntry(body)
    }
    modalOpen.value = false
    await loadEntries()
  } catch (e) {
    formError.value = formatApiError(e)
  } finally {
    saving.value = false
  }
}

async function remove(entry: TimetableEntryDetail) {
  if (!confirm(`Remove ${entry.subjectName} on ${WEEKDAY_LABELS[entry.weekday]}?`)) {
    return
  }
  try {
    await scheduleApi.removeTimetableEntry(entry.id)
    await loadEntries()
  } catch (e) {
    loadError.value = formatApiError(e)
  }
}

onMounted(loadBase)
</script>

<template>
  <div class="space-y-6">
    <VcsPageHeader title="Timetable" description="Weekly class schedule.">
      <template v-if="canManage" #actions>
        <VcsButton @click="openCreate">New entry</VcsButton>
      </template>
    </VcsPageHeader>

    <div
      v-if="loadError"
      class="flex flex-wrap items-center justify-between gap-3 rounded-md bg-danger/10 p-4 text-body-sm text-danger"
    >
      <span>{{ loadError }}</span>
      <VcsButton size="sm" variant="ghost" @click="loadEntries">Retry</VcsButton>
    </div>

    <div class="flex flex-wrap items-end justify-between gap-4">
      <div class="grid gap-4 sm:grid-cols-3">
        <VcsSelect v-model="sessionId" label="Session" :options="sessionFilterOptions" />
        <VcsSelect
          v-model="classId"
          label="Class"
          :options="classFilterOptions"
          @change="loadEntries"
        />
        <VcsSelect
          v-model="teacherId"
          label="Teacher"
          :options="teacherFilterOptions"
          @change="loadEntries"
        />
      </div>
    </div>

    <VcsCard v-if="loading" flush>
      <div class="p-6">
        <VcsLoadingState variant="rows" :count="4" label="Loading timetable" />
      </div>
    </VcsCard>
    <VcsCard v-else-if="entries.length === 0" flush>
      <VcsEmptyState
        title="No timetable entries"
        description="No entries match the selected filters."
      />
    </VcsCard>
    <div v-else class="overflow-x-auto">
      <div class="flex gap-2">
        <div
          v-for="day in WEEKDAYS"
          :key="day"
          class="w-40 shrink-0 rounded-lg bg-surface-subtle p-2"
        >
          <p class="mb-2 px-1 text-caption font-semibold uppercase tracking-wide text-text-muted">
            {{ WEEKDAY_LABELS[day] }}
          </p>
          <div class="space-y-2">
            <div
              v-for="entry in byWeekday[day]"
              :key="entry.id"
              class="rounded-md border border-border-default bg-surface p-2 text-xs shadow-sm"
            >
              <p class="font-semibold text-brand-primary">
                {{ entry.startTime.slice(0, 5) }}–{{ entry.endTime.slice(0, 5) }}
              </p>
              <p class="mt-1 font-medium text-text-primary">{{ entry.subjectName }}</p>
              <p class="text-text-secondary">
                {{ entry.className }}<span v-if="entry.sectionName"> / {{ entry.sectionName }}</span>
              </p>
              <p class="mt-0.5 text-text-muted">{{ entry.teacherName }}</p>
              <p v-if="entry.room" class="text-text-muted">Room {{ entry.room }}</p>
              <p v-if="entry.termName" class="mt-0.5 text-text-muted">{{ entry.termName }}</p>
              <div v-if="canManage" class="mt-1 flex gap-2">
                <VcsButton
                  size="sm"
                  variant="ghost"
                  @click="openEdit(entry)"
                >
                  Edit
                </VcsButton>
                <VcsButton
                  size="sm"
                  variant="danger"
                  @click="remove(entry)"
                >
                  Delete
                </VcsButton>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>

    <VcsModal
      :open="modalOpen"
      :title="editing ? 'Edit timetable entry' : 'New timetable entry'"
      size="lg"
      @close="modalOpen = false"
    >
      <form class="space-y-4" @submit.prevent="submit">
        <p
          v-if="formError"
          class="rounded-md bg-danger/10 p-3 text-body-sm text-danger"
        >
          {{ formError }}
        </p>
        <div class="grid gap-4 sm:grid-cols-2">
          <VcsSelect
            v-model="form.sessionId"
            label="Session"
            :options="formSessionOptions"
            required
          />
          <VcsSelect
            v-model="form.termId"
            label="Term (optional)"
            :options="formTermOptions"
          />
        </div>
        <div class="grid gap-4 sm:grid-cols-2">
          <VcsSelect
            v-model="form.classId"
            label="Class"
            :options="formClassOptions"
            placeholder="Select a class"
            required
            @change="form.sectionId = ''"
          />
          <VcsSelect
            v-model="form.sectionId"
            label="Section (optional)"
            :options="formSectionOptions"
          />
        </div>
        <div class="grid gap-4 sm:grid-cols-2">
          <VcsSelect
            v-model="form.subjectId"
            label="Subject"
            :options="formSubjectOptions"
            placeholder="Select a subject"
            required
          />
          <VcsSelect
            v-model="form.teacherId"
            label="Teacher"
            :options="formTeacherOptions"
            placeholder="Select a teacher"
            required
          />
        </div>
        <div class="grid gap-4 sm:grid-cols-3">
          <VcsSelect v-model="form.weekday" label="Weekday" :options="weekdayOptions" />
          <VcsInput v-model="form.startTime" label="Start" type="time" required />
          <VcsInput v-model="form.endTime" label="End" type="time" required />
        </div>
        <VcsInput v-model="form.room" label="Room (optional)" :maxlength="100" />
      </form>
      <template #footer>
        <VcsButton variant="secondary" @click="modalOpen = false">
          Cancel
        </VcsButton>
        <VcsButton
          :loading="saving"
          :disabled="saving || !form.sessionId || !form.classId || !form.subjectId || !form.teacherId || form.endTime <= form.startTime"
          @click="submit"
        >
          {{ saving ? 'Saving…' : 'Save' }}
        </VcsButton>
      </template>
    </VcsModal>
  </div>
</template>
