<script setup lang="ts">
import { useAuthStore } from '~/stores/auth'
import { academicsApi } from '~/services/academics'
import { peopleApi } from '~/services/people'
import { scheduleApi } from '~/services/schedule'
import { downloadCsv } from '~/services/reports'
import { usePaginated } from '~/composables/usePaginated'
import { formatApiError } from '~/utils/errors'
import type {
  AcademicSession,
  AttendanceReportRow,
  AttendanceSessionListItem,
  AttendanceStatus,
  SchoolClass,
  Section,
  Term,
} from '~/shared/types'

definePageMeta({ layout: 'staff', permissions: ['attendance.view'] })

const auth = useAuthStore()
const canMark = computed(() => auth.can('attendance.mark'))
const canUpdate = computed(() => auth.can('attendance.update'))
const canApprove = computed(() => auth.can('attendance.approve'))
const canExport = computed(() => auth.can('attendance.export'))

const tab = ref<'registers' | 'report'>('registers')
const sessions = ref<AcademicSession[]>([])
const classes = ref<SchoolClass[]>([])

const filterSessionId = ref('')
const filterClassId = ref('')
const filterStatus = ref('')

const { items, total, loading, error, load } =
  usePaginated<AttendanceSessionListItem>(scheduleApi.listSessions)

async function refreshSessions() {
  await load({
    perPage: 100,
    sessionId: filterSessionId.value || undefined,
    classId: filterClassId.value || undefined,
    status: filterStatus.value || undefined,
  })
}

async function loadFilterOptions() {
  const [sessPage, classPage] = await Promise.all([
    academicsApi.listSessions({ perPage: 100 }),
    academicsApi.listClasses({ perPage: 100, isActive: true }),
  ])
  sessions.value = sessPage.data
  classes.value = classPage.data
  filterSessionId.value =
    sessions.value.find((s) => s.isCurrent)?.id ?? sessions.value[0]?.id ?? ''
  await refreshSessions()
}

// --- Create register modal -------------------------------------------------
const createOpen = ref(false)
const creating = ref(false)
const createError = ref<string | null>(null)
const createForm = reactive({
  sessionId: '',
  termId: '',
  classId: '',
  sectionId: '',
  date: new Date().toISOString().slice(0, 10),
  notes: '',
})
const createTerms = ref<Term[]>([])
const createSections = ref<Section[]>([])

watch(
  () => createForm.sessionId,
  async (id) => {
    createTerms.value = []
    createForm.termId = ''
    if (id) {
      const page = await academicsApi.listTerms({ sessionId: id, perPage: 50 })
      createTerms.value = page.data
    }
  },
)
watch(
  () => createForm.classId,
  async (id) => {
    createSections.value = []
    if (id) {
      try {
        const detail = await academicsApi.getClass(id)
        createSections.value = detail.sections
      } catch {
        /* optional */
      }
    }
  },
)

function openCreate() {
  createError.value = null
  Object.assign(createForm, {
    sessionId: filterSessionId.value || sessions.value[0]?.id || '',
    termId: '',
    classId: filterClassId.value || '',
    sectionId: '',
    date: new Date().toISOString().slice(0, 10),
    notes: '',
  })
  createOpen.value = true
}

async function submitCreate() {
  creating.value = true
  createError.value = null
  try {
    await scheduleApi.createSession({
      sessionId: createForm.sessionId,
      classId: createForm.classId,
      date: createForm.date,
      ...(createForm.termId ? { termId: createForm.termId } : {}),
      ...(createForm.sectionId ? { sectionId: createForm.sectionId } : {}),
      ...(createForm.notes ? { notes: createForm.notes } : {}),
    })
    createOpen.value = false
    await refreshSessions()
  } catch (e) {
    createError.value = formatApiError(e)
  } finally {
    creating.value = false
  }
}

// --- Marking modal ---------------------------------------------------------
interface MarkRow {
  studentId: string
  studentName: string
  status: AttendanceStatus
  remark: string
}

const markOpen = ref(false)
const markSaving = ref(false)
const markError = ref<string | null>(null)
const markSession = ref<AttendanceSessionListItem | null>(null)
const markRows = ref<MarkRow[]>([])

async function openMark(row: AttendanceSessionListItem) {
  markError.value = null
  markOpen.value = true
  markSaving.value = true
  markSession.value = row
  markRows.value = []
  try {
    const [detail, enrollRes] = await Promise.all([
      scheduleApi.getSession(row.id),
      peopleApi.listEnrollments({
        perPage: 100,
        sessionId: row.sessionId,
        classId: row.classId,
        status: 'active',
      }),
    ])
    const rows: MarkRow[] = enrollRes.data.map((e) => {
      const existing = detail.records.find((r) => r.studentId === e.studentId)
      return {
        studentId: e.studentId,
        studentName: e.studentName,
        status: existing?.status ?? 'present',
        remark: existing?.remark ?? '',
      }
    })
    // Keep records for students who are no longer actively enrolled.
    const known = new Set(rows.map((r) => r.studentId))
    for (const record of detail.records) {
      if (!known.has(record.studentId)) {
        rows.push({
          studentId: record.studentId,
          studentName: record.studentName,
          status: record.status,
          remark: record.remark ?? '',
        })
      }
    }
    rows.sort((a, b) => a.studentName.localeCompare(b.studentName))
    markRows.value = rows
  } catch (e) {
    markError.value = formatApiError(e)
  } finally {
    markSaving.value = false
  }
}

async function saveMarks() {
  if (!markSession.value) {
    return
  }
  markSaving.value = true
  markError.value = null
  try {
    const updated = await scheduleApi.markAttendance(markSession.value.id, {
      records: markRows.value.map((r) => ({
        studentId: r.studentId,
        status: r.status,
        ...(r.remark ? { remark: r.remark } : {}),
      })),
    })
    markSession.value = { ...markSession.value, status: updated.status }
    await refreshSessions()
  } catch (e) {
    markError.value = formatApiError(e)
  } finally {
    markSaving.value = false
  }
}

async function submitRegister() {
  if (!markSession.value) {
    return
  }
  try {
    const updated = await scheduleApi.submitSession(markSession.value.id)
    markSession.value = { ...markSession.value, status: updated.status }
    await refreshSessions()
  } catch (e) {
    markError.value = formatApiError(e)
  }
}

async function approveRegister() {
  if (!markSession.value) {
    return
  }
  try {
    const updated = await scheduleApi.approveSession(markSession.value.id)
    markSession.value = { ...markSession.value, status: updated.status }
    await refreshSessions()
  } catch (e) {
    markError.value = formatApiError(e)
  }
}

async function deleteRegister(row: AttendanceSessionListItem) {
  if (!confirm(`Delete the register for ${row.date}?`)) {
    return
  }
  try {
    await scheduleApi.removeSession(row.id)
    await refreshSessions()
  } catch (e) {
    error.value = formatApiError(e)
  }
}

async function premarkRegister(row: { id: string }) {
  try {
    const updated = await scheduleApi.premarkFromGate(row.id)
    if (markSession.value?.id === row.id) {
      markSession.value = {
        ...markSession.value,
        ...updated,
        recordCount: updated.records.length,
      }
    }
    await refreshSessions()
  } catch (e) {
    error.value = formatApiError(e)
  }
}

// --- Report tab ------------------------------------------------------------
const reportLoading = ref(false)
const reportError = ref<string | null>(null)
const reportRows = ref<AttendanceReportRow[]>([])
const reportLoaded = ref(false)
const reportForm = reactive({
  sessionId: '',
  termId: '',
  classId: '',
  sectionId: '',
})
const reportTerms = ref<Term[]>([])
const reportSections = ref<Section[]>([])

watch(
  () => reportForm.sessionId,
  async (id) => {
    reportTerms.value = []
    reportForm.termId = ''
    if (id) {
      const page = await academicsApi.listTerms({ sessionId: id, perPage: 50 })
      reportTerms.value = page.data
    }
  },
)
watch(
  () => reportForm.classId,
  async (id) => {
    reportSections.value = []
    reportForm.sectionId = ''
    if (id) {
      try {
        const detail = await academicsApi.getClass(id)
        reportSections.value = detail.sections
      } catch {
        /* optional */
      }
    }
  },
)

function initReportFilters() {
  if (reportForm.sessionId) {
    return
  }
  Object.assign(reportForm, {
    sessionId: filterSessionId.value || sessions.value[0]?.id || '',
    classId: filterClassId.value || '',
    termId: '',
    sectionId: '',
  })
}

async function loadReport() {
  if (!reportForm.sessionId || !reportForm.classId) {
    return
  }
  reportLoading.value = true
  reportError.value = null
  try {
    const res = await scheduleApi.classReport({
      sessionId: reportForm.sessionId,
      classId: reportForm.classId,
      ...(reportForm.termId ? { termId: reportForm.termId } : {}),
      ...(reportForm.sectionId ? { sectionId: reportForm.sectionId } : {}),
    })
    reportRows.value = res.data
    reportLoaded.value = true
  } catch (e) {
    reportError.value = formatApiError(e)
  } finally {
    reportLoading.value = false
  }
}

const exporting = ref(false)
const exportError = ref<string | null>(null)

async function exportReport(format: 'csv' | 'xlsx') {
  if (!reportForm.sessionId || !reportForm.classId) {
    return
  }
  exporting.value = true
  exportError.value = null
  try {
    await downloadCsv(
      '/attendance/report',
      `class-attendance.${format}`,
      {
        sessionId: reportForm.sessionId,
        classId: reportForm.classId,
        ...(reportForm.termId ? { termId: reportForm.termId } : {}),
        ...(reportForm.sectionId ? { sectionId: reportForm.sectionId } : {}),
      },
      format,
    )
  } catch (e) {
    exportError.value = formatApiError(e)
  } finally {
    exporting.value = false
  }
}

watch(tab, (value) => {
  if (value === 'report') {
    initReportFilters()
  }
})

onMounted(loadFilterOptions)
</script>

<template>
  <div class="space-y-6">
    <VcsPageHeader title="Attendance">
      <template v-if="canMark && tab === 'registers'" #actions>
        <VcsButton @click="openCreate">New register</VcsButton>
      </template>
    </VcsPageHeader>

    <!-- Tabs -->
    <div class="inline-flex rounded-lg border border-border-strong bg-surface p-1">
      <button
        type="button"
        class="rounded-md px-4 py-1.5 text-body-sm font-semibold transition"
        :class="
          tab === 'registers'
            ? 'bg-brand-primary text-text-inverse'
            : 'text-text-secondary hover:bg-surface-subtle'
        "
        @click="tab = 'registers'"
      >
        Registers
      </button>
      <button
        type="button"
        class="rounded-md px-4 py-1.5 text-body-sm font-semibold transition"
        :class="
          tab === 'report'
            ? 'bg-brand-primary text-text-inverse'
            : 'text-text-secondary hover:bg-surface-subtle'
        "
        @click="tab = 'report'"
      >
        Class report
      </button>
    </div>

    <!-- Registers -->
    <section v-if="tab === 'registers'" class="space-y-4">
      <VcsCard>
        <div class="grid grid-cols-1 gap-3 sm:grid-cols-3">
          <VcsSelect
            v-model="filterSessionId"
            label="Session"
            :options="sessions.map((s) => ({ label: s.name, value: s.id }))"
            @change="refreshSessions"
          />
          <VcsSelect
            v-model="filterClassId"
            label="Class"
            :options="[
              { label: 'All classes', value: '' },
              ...classes.map((klass) => ({ label: klass.name, value: klass.id })),
            ]"
            @change="refreshSessions"
          />
          <VcsSelect
            v-model="filterStatus"
            label="Status"
            :options="[
              { label: 'Any status', value: '' },
              { label: 'Open', value: 'open' },
              { label: 'Submitted', value: 'submitted' },
              { label: 'Approved', value: 'approved' },
            ]"
            @change="refreshSessions"
          />
        </div>
      </VcsCard>

      <div
        v-if="error"
        class="flex flex-wrap items-center justify-between gap-3 rounded-md bg-danger/10 p-4 text-body-sm text-danger"
      >
        <span>{{ error }}</span>
        <VcsButton size="sm" variant="ghost" @click="refreshSessions">Retry</VcsButton>
      </div>

      <VcsCard v-if="loading" flush>
        <div class="p-6">
          <VcsLoadingState variant="rows" :count="3" label="Loading registers" />
        </div>
      </VcsCard>
      <VcsCard v-else-if="items.length === 0" flush>
        <VcsEmptyState title="No attendance registers" />
      </VcsCard>
      <VcsTable v-else>
        <template #caption>Attendance registers</template>
        <template #header>
          <tr>
            <th scope="col">Date</th>
            <th scope="col">Class / section</th>
            <th scope="col">Term</th>
            <th scope="col">Records</th>
            <th scope="col">Status</th>
            <th scope="col" class="text-right">Actions</th>
          </tr>
        </template>
        <tr v-for="row in items" :key="row.id">
          <td class="font-medium text-text-primary">{{ row.date }}</td>
          <td class="text-text-secondary">{{ row.className }}<span v-if="row.sectionName"> / {{ row.sectionName }}</span></td>
          <td class="text-text-secondary">{{ row.termName || '—' }}</td>
          <td class="text-text-secondary">{{ row.recordCount }}</td>
          <td>
            <VcsStatusBadge :status="row.status" />
          </td>
          <td class="text-right">
            <div class="flex flex-wrap justify-end gap-2">
              <VcsButton size="sm" variant="ghost" @click="openMark(row)">
                {{ canMark && row.status !== 'approved' ? 'Mark' : 'View' }}
              </VcsButton>
              <VcsButton
                v-if="canMark && row.status === 'open'"
                size="sm"
                variant="secondary"
                @click="premarkRegister(row)"
              >
                Gate pre-mark
              </VcsButton>
              <VcsButton
                v-if="canUpdate && row.status === 'open'"
                size="sm"
                variant="danger"
                @click="deleteRegister(row)"
              >
                Delete
              </VcsButton>
            </div>
          </td>
        </tr>
      </VcsTable>
    </section>

    <!-- Report -->
    <section v-else class="space-y-4">
      <VcsCard>
        <div class="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <VcsSelect
            v-model="reportForm.sessionId"
            label="Session"
            :options="sessions.map((s) => ({ label: s.name, value: s.id }))"
          />
          <VcsSelect
            v-model="reportForm.termId"
            label="Term"
            :options="[
              { label: 'Whole session', value: '' },
              ...reportTerms.map((t) => ({ label: t.name, value: t.id })),
            ]"
          />
          <VcsSelect
            v-model="reportForm.classId"
            label="Class"
            :options="[
              { label: 'Select a class', value: '', disabled: true },
              ...classes.map((klass) => ({ label: klass.name, value: klass.id })),
            ]"
          />
          <VcsSelect
            v-model="reportForm.sectionId"
            label="Section"
            :options="[
              { label: 'Whole class', value: '' },
              ...reportSections.map((sec) => ({ label: sec.name, value: sec.id })),
            ]"
          />
        </div>
        <div class="mt-4 flex flex-wrap items-center gap-3">
          <VcsButton
            :loading="reportLoading"
            :disabled="!reportForm.sessionId || !reportForm.classId"
            @click="loadReport"
          >
            {{ reportLoading ? 'Loading…' : 'Run report' }}
          </VcsButton>
          <template v-if="canExport && reportLoaded">
            <VcsButton variant="secondary" :disabled="exporting" @click="exportReport('csv')">
              Export CSV
            </VcsButton>
            <VcsButton variant="secondary" :disabled="exporting" @click="exportReport('xlsx')">
              Export Excel
            </VcsButton>
          </template>
        </div>
      </VcsCard>

      <p v-if="exportError" class="rounded-md bg-danger/10 p-3 text-body-sm text-danger">
        {{ exportError }}
      </p>

      <p v-if="reportError" class="rounded-md bg-danger/10 p-3 text-body-sm text-danger">
        {{ reportError }}
      </p>

      <VcsCard v-if="reportLoaded && reportRows.length === 0" flush>
        <VcsEmptyState title="No enrolled students" />
      </VcsCard>
      <VcsTable v-else-if="reportLoaded">
        <template #caption>Class attendance report</template>
        <template #header>
          <tr>
            <th scope="col">Student</th>
            <th scope="col" class="text-center">Total</th>
            <th scope="col" class="text-center">Present</th>
            <th scope="col" class="text-center">Late</th>
            <th scope="col" class="text-center">Absent</th>
            <th scope="col" class="text-center">Excused</th>
            <th scope="col" class="text-right">Attendance</th>
          </tr>
        </template>
        <tr v-for="row in reportRows" :key="row.studentId">
          <td class="font-medium text-text-primary">{{ row.admissionNumber }} — {{ row.studentName }}</td>
          <td class="text-center text-text-secondary">{{ row.total }}</td>
          <td class="text-center text-success">{{ row.present }}</td>
          <td class="text-center text-warning">{{ row.late }}</td>
          <td class="text-center text-danger">{{ row.absent }}</td>
          <td class="text-center text-text-secondary">{{ row.excused }}</td>
          <td
            class="text-right font-medium"
            :class="
              row.attendanceRate === null
                ? 'text-text-muted'
                : row.attendanceRate >= 90
                  ? 'text-success'
                  : row.attendanceRate >= 75
                    ? 'text-warning'
                    : 'text-danger'
            "
          >
            {{ row.attendanceRate === null ? '—' : `${row.attendanceRate}%` }}
          </td>
        </tr>
      </VcsTable>
    </section>

    <!-- Create register modal -->
    <VcsModal
      :open="createOpen"
      title="New attendance register"
      size="md"
      @close="createOpen = false"
    >
      <form class="space-y-4" @submit.prevent="submitCreate">
        <p v-if="createError" class="rounded-md bg-danger/10 p-3 text-body-sm text-danger">
          {{ createError }}
        </p>
        <div class="grid gap-4 sm:grid-cols-2">
          <VcsSelect
            v-model="createForm.sessionId"
            label="Session"
            required
            :options="sessions.map((s) => ({ label: s.name, value: s.id }))"
          />
          <VcsSelect
            v-model="createForm.termId"
            label="Term (optional)"
            :options="[
              { label: 'Whole session', value: '' },
              ...createTerms.map((t) => ({ label: t.name, value: t.id })),
            ]"
          />
        </div>
        <div class="grid gap-4 sm:grid-cols-3">
          <VcsSelect
            v-model="createForm.classId"
            label="Class"
            required
            :options="[
              { label: 'Select', value: '', disabled: true },
              ...classes.map((klass) => ({ label: klass.name, value: klass.id })),
            ]"
          />
          <VcsSelect
            v-model="createForm.sectionId"
            label="Section"
            :options="[
              { label: 'Whole class', value: '' },
              ...createSections.map((sec) => ({ label: sec.name, value: sec.id })),
            ]"
          />
          <VcsInput v-model="createForm.date" label="Date" type="date" required />
        </div>
        <div class="space-y-1.5">
          <label class="block text-body-sm font-semibold text-text-primary">
            Notes (optional)
          </label>
          <textarea
            v-model="createForm.notes"
            rows="2"
            maxlength="5000"
            class="w-full rounded-md border border-border-strong bg-surface px-3.5 py-2 text-body text-text-primary placeholder:text-text-muted focus:border-brand-primary focus:outline-none focus:ring-2 focus:ring-brand-primary/25"
          />
        </div>
      </form>
      <template #footer>
        <VcsButton variant="secondary" @click="createOpen = false">Cancel</VcsButton>
        <VcsButton
          :loading="creating"
          :disabled="creating || !createForm.sessionId || !createForm.classId || !createForm.date"
          @click="submitCreate"
        >
          {{ creating ? 'Creating…' : 'Create' }}
        </VcsButton>
      </template>
    </VcsModal>

    <!-- Marking modal -->
    <VcsModal
      :open="markOpen"
      :title="markSession ? `Attendance — ${markSession.className}${markSession.sectionName ? ` / ${markSession.sectionName}` : ''} · ${markSession.date}` : 'Attendance'"
      size="lg"
      @close="markOpen = false"
    >
      <p v-if="markError" class="mb-3 rounded-md bg-danger/10 p-3 text-body-sm text-danger">
        {{ markError }}
      </p>
      <p
        v-if="markSaving && markRows.length === 0"
        class="py-8 text-center text-body-sm text-text-muted"
      >
        Loading roster…
      </p>
      <div v-else class="max-h-96 overflow-y-auto">
        <table class="w-full text-left text-body-sm">
          <thead>
            <tr class="sticky top-0 bg-surface-subtle text-caption font-semibold uppercase tracking-wide text-text-secondary">
              <th class="px-3 py-2">Student</th>
              <th class="px-3 py-2">Status</th>
              <th class="px-3 py-2">Remark</th>
            </tr>
          </thead>
          <tbody class="divide-y divide-border-default">
            <tr v-for="row in markRows" :key="row.studentId">
              <td class="px-3 py-2 font-medium text-text-primary">{{ row.studentName }}</td>
              <td class="px-3 py-2">
                <select
                  v-model="row.status"
                  :disabled="!canMark || markSession?.status === 'approved'"
                  class="rounded-md border border-border-strong bg-surface px-2 py-1 text-body-sm text-text-primary focus:border-brand-primary focus:outline-none focus:ring-2 focus:ring-brand-primary/25 disabled:cursor-not-allowed disabled:bg-surface-subtle"
                >
                  <option value="present">Present</option>
                  <option value="absent">Absent</option>
                  <option value="late">Late</option>
                  <option value="excused">Excused</option>
                </select>
              </td>
              <td class="px-3 py-2">
                <input
                  v-model="row.remark"
                  :disabled="!canMark || markSession?.status === 'approved'"
                  maxlength="255"
                  placeholder="—"
                  class="w-full rounded-md border border-border-strong bg-surface px-2 py-1 text-body-sm text-text-primary placeholder:text-text-muted focus:border-brand-primary focus:outline-none focus:ring-2 focus:ring-brand-primary/25 disabled:cursor-not-allowed disabled:bg-surface-subtle"
                />
              </td>
            </tr>
          </tbody>
        </table>
      </div>
      <template #footer>
        <VcsStatusBadge v-if="markSession" :status="markSession.status" class="mr-auto" />
        <VcsButton variant="secondary" @click="markOpen = false">Close</VcsButton>
        <VcsButton
          v-if="canMark && markSession?.status !== 'approved'"
          :loading="markSaving"
          :disabled="markSaving"
          @click="saveMarks"
        >
          {{ markSaving ? 'Saving…' : 'Save marks' }}
        </VcsButton>
        <VcsButton
          v-if="canMark && markSession?.status === 'open'"
          :loading="markSaving"
          :disabled="markSaving"
          variant="secondary"
          @click="markSession && premarkRegister({ id: markSession.id })"
        >
          Gate pre-mark
        </VcsButton>
        <VcsButton
          v-if="canUpdate && markSession?.status === 'open'"
          :loading="markSaving"
          :disabled="markSaving"
          variant="secondary"
          @click="submitRegister"
        >
          Submit for approval
        </VcsButton>
        <VcsButton
          v-if="canApprove && markSession?.status === 'submitted'"
          :loading="markSaving"
          :disabled="markSaving"
          variant="gold"
          @click="approveRegister"
        >
          Approve
        </VcsButton>
      </template>
    </VcsModal>
  </div>
</template>
