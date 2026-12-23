<script setup lang="ts">
import { useAuthStore } from '~/stores/auth'
import { academicsApi } from '~/services/academics'
import { assignmentsApi } from '~/services/assignments'
import { formatApiError } from '~/utils/errors'
import { PUBLICATION_STATUSES } from '~/shared/schemas'
import type {
  AcademicSession,
  AssignmentDetail,
  AssignmentListItem,
  AssignmentSubmission,
  SchoolClass,
  Section,
  Subject,
  SubmissionDetail,
  Term,
} from '~/shared/types'

definePageMeta({
  layout: 'staff',
  permissions: ['assignments.view'],
  middleware: ['family-portal-layout'],
})

const auth = useAuthStore()
const isStaff = computed(() => auth.can('assignments.create'))
const canGrade = computed(() => auth.can('submissions.grade'))

// --- Reference data --------------------------------------------------------
const loading = ref(false)
const loadError = ref<string | null>(null)
const assignments = ref<AssignmentListItem[]>([])
const sessions = ref<AcademicSession[]>([])
const terms = ref<Term[]>([])
const classes = ref<SchoolClass[]>([])
const sections = ref<Section[]>([])
const subjects = ref<Subject[]>([])

const filters = reactive({ sessionId: '', classId: '', status: '' })
const currentSessionId = ref('')

async function loadBase() {
  const [sessPage, classPage, sectionPage, subjectPage] = await Promise.all([
    academicsApi.listSessions({ perPage: 100 }),
    academicsApi.listClasses({ perPage: 100, isActive: true }),
    academicsApi.listSections({ perPage: 100 }),
    academicsApi.listSubjects({ perPage: 100, isActive: true }),
  ])
  sessions.value = sessPage.data
  classes.value = classPage.data
  sections.value = sectionPage.data
  subjects.value = subjectPage.data
  currentSessionId.value =
    sessions.value.find((s) => s.isCurrent)?.id ?? sessions.value[0]?.id ?? ''
  filters.sessionId = currentSessionId.value
  await loadAssignments()
}

async function loadTerms(sessionId: string) {
  if (!sessionId) {
    terms.value = []
    return
  }
  const page = await academicsApi.listTerms({ sessionId, perPage: 50 })
  terms.value = page.data
}

async function loadAssignments() {
  loading.value = true
  loadError.value = null
  try {
    const res = isStaff.value
      ? await assignmentsApi.list({
          sessionId: filters.sessionId || undefined,
          classId: filters.classId || undefined,
          status: (filters.status || undefined) as never,
        })
      : await assignmentsApi.listMyAssignments({
          sessionId: filters.sessionId || undefined,
        })
    assignments.value = res.data
  } catch (e) {
    loadError.value = formatApiError(e)
  } finally {
    loading.value = false
  }
}

watch(
  () => filters.sessionId,
  async (id) => {
    await loadTerms(id)
    await loadAssignments()
  },
)
watch(
  () => [filters.classId, filters.status],
  async () => {
    if (isStaff.value) {
      await loadAssignments()
    }
  },
)

onMounted(loadBase)

// --- Shared helpers --------------------------------------------------------
function subjectName(id: string) {
  return subjects.value.find((s) => s.id === id)?.name ?? '—'
}
function className(id: string) {
  return classes.value.find((c) => c.id === id)?.name ?? '—'
}
function formatDue(value: string | null) {
  if (!value) {
    return 'No due date'
  }
  return new Date(value).toLocaleString(undefined, {
    dateStyle: 'medium',
    timeStyle: 'short',
  })
}
function isOverdue(a: AssignmentListItem) {
  return Boolean(
    a.dueDate &&
      a.mySubmission &&
      (a.mySubmission.status === 'draft') &&
      new Date(a.dueDate).getTime() < Date.now(),
  )
}

// --- Staff: create / edit --------------------------------------------------
const editOpen = ref(false)
const editing = ref<AssignmentListItem | null>(null)
const saving = ref(false)
const formError = ref<string | null>(null)
const form = reactive({
  sessionId: '',
  termId: '',
  classId: '',
  sectionId: '',
  subjectId: '',
  title: '',
  instructions: '',
  maxScore: 100,
  dueLocal: '',
  publishLocal: '',
  status: 'draft' as (typeof PUBLICATION_STATUSES)[number],
})

const sectionsForClass = computed(() =>
  sections.value.filter((s) => s.classId === form.classId),
)

watch(
  () => form.classId,
  () => {
    // Keep the section only when it still belongs to the class.
    if (form.sectionId && !sectionsForClass.value.some((s) => s.id === form.sectionId)) {
      form.sectionId = ''
    }
  },
)

function openCreate() {
  editing.value = null
  Object.assign(form, {
    sessionId: currentSessionId.value,
    termId: '',
    classId: '',
    sectionId: '',
    subjectId: '',
    title: '',
    instructions: '',
    maxScore: 100,
    dueLocal: '',
    publishLocal: '',
    status: 'draft',
  })
  formError.value = null
  editOpen.value = true
}

function openEdit(a: AssignmentListItem) {
  editing.value = a
  Object.assign(form, {
    sessionId: a.sessionId,
    termId: a.termId ?? '',
    classId: a.classId,
    sectionId: a.sectionId ?? '',
    subjectId: a.subjectId,
    title: a.title,
    instructions: a.instructions ?? '',
    maxScore: a.maxScore,
    dueLocal: a.dueDate ? a.dueDate.slice(0, 16) : '',
    publishLocal: a.publishedAt ? a.publishedAt.slice(0, 16) : '',
    status: a.status,
  })
  formError.value = null
  editOpen.value = true
}

async function submitForm() {
  saving.value = true
  formError.value = null
  const payload = {
    sessionId: form.sessionId,
    termId: form.termId || null,
    classId: form.classId,
    sectionId: form.sectionId || null,
    subjectId: form.subjectId,
    title: form.title.trim(),
    instructions: form.instructions.trim() || null,
    maxScore: form.maxScore,
    dueDate: form.dueLocal ? new Date(form.dueLocal).toISOString() : null,
    status: form.status,
    ...(form.status === 'scheduled'
      ? {
          publishedAt: form.publishLocal
            ? new Date(form.publishLocal).toISOString()
            : null,
        }
      : {}),
  }
  try {
    if (editing.value) {
      await assignmentsApi.update(editing.value.id, payload)
    } else {
      await assignmentsApi.create(payload)
    }
    editOpen.value = false
    await loadAssignments()
  } catch (e) {
    formError.value = formatApiError(e)
  } finally {
    saving.value = false
  }
}

async function removeAssignment(a: AssignmentListItem) {
  if (!confirm(`Delete "${a.title}"? Attachments and submissions will also be removed.`)) {
    return
  }
  try {
    await assignmentsApi.remove(a.id)
    await loadAssignments()
  } catch (e) {
    loadError.value = formatApiError(e)
  }
}

// --- Staff: manage attachments + submissions --------------------------------
const manageOpen = ref(false)
const managing = ref<AssignmentDetail | null>(null)
const submissions = ref<SubmissionDetail[]>([])
const manageError = ref<string | null>(null)
const attachmentFile = ref<File | null>(null)
const uploading = ref(false)

async function openManage(a: AssignmentListItem) {
  manageError.value = null
  try {
    const [detail, subs] = await Promise.all([
      assignmentsApi.get(a.id),
      assignmentsApi.listSubmissions(a.id, { perPage: 100 }),
    ])
    managing.value = detail
    submissions.value = subs.data
    manageOpen.value = true
  } catch (e) {
    manageError.value = formatApiError(e)
  }
}

async function uploadAttachment() {
  if (!managing.value || !attachmentFile.value) {
    return
  }
  uploading.value = true
  manageError.value = null
  try {
    await assignmentsApi.uploadAttachment(managing.value.id, attachmentFile.value)
    attachmentFile.value = null
    managing.value = await assignmentsApi.get(managing.value.id)
  } catch (e) {
    manageError.value = formatApiError(e)
  } finally {
    uploading.value = false
  }
}

async function removeAttachment(attachmentId: string) {
  if (!managing.value || !confirm('Remove this attachment?')) {
    return
  }
  try {
    await assignmentsApi.removeAttachment(managing.value.id, attachmentId)
    managing.value = await assignmentsApi.get(managing.value.id)
  } catch (e) {
    manageError.value = formatApiError(e)
  }
}

const gradeDraft = reactive<Record<string, { score: string; feedback: string }>>({})

function startGrade(s: SubmissionDetail) {
  gradeDraft[s.id] = {
    score: s.score === null ? '' : String(s.score),
    feedback: s.feedback ?? '',
  }
}

function ensureGrade(s: SubmissionDetail) {
  if (!gradeDraft[s.id]) {
    startGrade(s)
  }
}

function setGradeScore(s: SubmissionDetail, value: string) {
  ensureGrade(s)
  gradeDraft[s.id]!.score = value
}

function setGradeFeedback(s: SubmissionDetail, value: string) {
  ensureGrade(s)
  gradeDraft[s.id]!.feedback = value
}

async function saveGrade(s: SubmissionDetail) {
  const draft = gradeDraft[s.id]
  if (!draft || !managing.value) {
    return
  }
  try {
    await assignmentsApi.gradeSubmission(
      managing.value.id,
      s.studentId,
      {
        score: Number(draft.score),
        feedback: draft.feedback.trim() || null,
      },
    )
    const subs = await assignmentsApi.listSubmissions(managing.value.id, { perPage: 100 })
    submissions.value = subs.data
  } catch (e) {
    manageError.value = formatApiError(e)
  }
}

// --- Student workspace -----------------------------------------------------
const workOpen = ref(false)
const workAssignment = ref<AssignmentListItem | null>(null)
const workDetail = ref<AssignmentDetail | null>(null)
const workSubmission = ref<AssignmentSubmission | null>(null)
const workText = ref('')
const workFile = ref<File | null>(null)
const workError = ref<string | null>(null)
const workBusy = ref(false)

async function openWork(a: AssignmentListItem) {
  workAssignment.value = a
  workDetail.value = null
  workError.value = null
  workFile.value = null
  try {
    const [detail, res] = await Promise.all([
      assignmentsApi.get(a.id),
      assignmentsApi.getMySubmission(a.id),
    ])
    workDetail.value = detail
    const sub = res && 'data' in res ? res.data : (res as AssignmentSubmission | null)
    workSubmission.value = sub
    workText.value = sub?.textContent ?? ''
    workOpen.value = true
  } catch (e) {
    workError.value = formatApiError(e)
  }
}

const locked = computed(
  () =>
    workSubmission.value?.status === 'graded' ||
    workSubmission.value?.status === 'returned',
)

async function saveDraft() {
  if (!workAssignment.value) {
    return
  }
  workBusy.value = true
  workError.value = null
  try {
    if (workFile.value) {
      workSubmission.value = await assignmentsApi.uploadSubmission(
        workAssignment.value.id,
        workFile.value,
        workText.value,
      )
    } else {
      workSubmission.value = await assignmentsApi.saveTextSubmission(
        workAssignment.value.id,
        { textContent: workText.value },
      )
    }
    workFile.value = null
    await loadAssignments()
  } catch (e) {
    workError.value = formatApiError(e)
  } finally {
    workBusy.value = false
  }
}

async function submitWork() {
  if (!workAssignment.value) {
    return
  }
  workBusy.value = true
  workError.value = null
  try {
    if (workFile.value) {
      await assignmentsApi.uploadSubmission(
        workAssignment.value.id,
        workFile.value,
        workText.value,
      )
    } else if (!workSubmission.value || workText.value !== (workSubmission.value.textContent ?? '')) {
      await assignmentsApi.saveTextSubmission(workAssignment.value.id, {
        textContent: workText.value,
      })
    }
    workSubmission.value = await assignmentsApi.submit(workAssignment.value.id)
    workOpen.value = false
    await loadAssignments()
  } catch (e) {
    workError.value = formatApiError(e)
  } finally {
    workBusy.value = false
  }
}

async function removeMyFile() {
  if (!workAssignment.value || !confirm('Remove your uploaded file?')) {
    return
  }
  try {
    workSubmission.value = await assignmentsApi.saveTextSubmission(
      workAssignment.value.id,
      { removeFile: true },
    )
  } catch (e) {
    workError.value = formatApiError(e)
  }
}

function formatBytes(bytes: number | null | undefined) {
  if (!bytes) {
    return ''
  }
  const units = ['B', 'KB', 'MB', 'GB']
  let value = bytes
  let i = 0
  while (value >= 1024 && i < units.length - 1) {
    value /= 1024
    i += 1
  }
  return `${value.toFixed(value < 10 && i > 0 ? 1 : 0)} ${units[i]}`
}
</script>

<template>
  <div class="space-y-6">
    <VcsPageHeader
      :title="isStaff ? 'Assignments' : 'My Assignments'"
      :description="
        isStaff
          ? 'Set work, attach materials and grade submissions.'
          : 'Published work for your enrolled classes.'
      "
    >
      <template v-if="isStaff" #actions>
        <VcsButton @click="openCreate">New assignment</VcsButton>
      </template>
    </VcsPageHeader>

    <div class="flex flex-wrap gap-3">
      <select
        v-model="filters.sessionId"
        class="rounded-md border border-border-strong bg-surface px-3 py-2 text-body-sm text-text-primary"
      >
        <option value="">All sessions</option>
        <option v-for="s in sessions" :key="s.id" :value="s.id">{{ s.name }}</option>
      </select>
      <template v-if="isStaff">
        <select
          v-model="filters.classId"
          class="rounded-md border border-border-strong bg-surface px-3 py-2 text-body-sm text-text-primary"
        >
          <option value="">All classes</option>
          <option v-for="c in classes" :key="c.id" :value="c.id">{{ c.name }}</option>
        </select>
        <select
          v-model="filters.status"
          class="rounded-md border border-border-strong bg-surface px-3 py-2 text-body-sm text-text-primary"
        >
          <option value="">All statuses</option>
          <option v-for="s in PUBLICATION_STATUSES" :key="s" :value="s">
            {{ s.charAt(0).toUpperCase() + s.slice(1) }}
          </option>
        </select>
      </template>
    </div>

    <p v-if="loadError" class="rounded-md bg-danger/10 p-3 text-body-sm text-danger">{{ loadError }}</p>

    <VcsCard v-if="loading" flush>
      <div class="p-6">
        <VcsLoadingState variant="rows" :count="3" label="Loading assignments" />
      </div>
    </VcsCard>

    <VcsCard v-else-if="assignments.length === 0" flush>
      <VcsEmptyState title="No assignments found." />
    </VcsCard>

    <div v-else class="space-y-3">
      <VcsCard v-for="a in assignments" :key="a.id">
        <div class="flex flex-wrap items-start justify-between gap-3">
          <div>
            <div class="flex flex-wrap items-center gap-2">
              <h2 class="text-body font-semibold text-text-primary">{{ a.title }}</h2>
              <VcsStatusBadge :status="a.status" />
              <VcsStatusBadge
                v-if="isStaff === false && a.mySubmission"
                :status="a.mySubmission.status"
              />
            </div>
            <p class="mt-1 text-body-sm text-text-secondary">
              {{ subjectName(a.subjectId) }} · {{ className(a.classId)
              }}<template v-if="a.sectionName"> · {{ a.sectionName }}</template>
              · {{ formatDue(a.dueDate) }}
              <template v-if="a.status === 'scheduled' && a.publishedAt">
                · Publishes {{ formatDue(a.publishedAt) }}
              </template>
            </p>
          </div>
          <div class="flex flex-wrap gap-2">
            <VcsButton
              v-if="isStaff"
              size="sm"
              variant="secondary"
              @click="openManage(a)"
            >
              Manage
            </VcsButton>
            <VcsButton
              v-if="isStaff"
              size="sm"
              variant="secondary"
              @click="openEdit(a)"
            >
              Edit
            </VcsButton>
            <VcsButton
              v-if="isStaff"
              size="sm"
              variant="danger"
              @click="removeAssignment(a)"
            >
              Delete
            </VcsButton>
            <VcsButton
              v-else
              size="sm"
              @click="openWork(a)"
            >
              {{ a.mySubmission ? 'View / edit work' : 'Start work' }}
            </VcsButton>
          </div>
        </div>
        <p
          v-if="!isStaff && isOverdue(a)"
          class="mt-2 text-caption font-medium text-warning"
        >
          The due date has passed — submission will be marked late.
        </p>
      </VcsCard>
    </div>

    <!-- Staff: create / edit -->
    <VcsModal
      :open="editOpen"
      :title="editing ? 'Edit assignment' : 'New assignment'"
      size="md"
      @close="editOpen = false"
    >
      <form class="space-y-4" @submit.prevent="submitForm">
        <p v-if="formError" class="rounded-md bg-danger/10 p-3 text-body-sm text-danger">{{ formError }}</p>
        <div class="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <VcsSelect
            v-model="form.sessionId"
            label="Session"
            required
            :options="sessions.map((s) => ({ label: s.name, value: s.id }))"
          />
          <VcsSelect
            v-model="form.termId"
            label="Term (optional)"
            :options="[
              { label: 'Whole session', value: '' },
              ...terms.map((t) => ({ label: t.name, value: t.id })),
            ]"
          />
          <VcsSelect
            v-model="form.classId"
            label="Class"
            required
            placeholder="Select class"
            :options="classes.map((c) => ({ label: c.name, value: c.id }))"
          />
          <VcsSelect
            v-model="form.sectionId"
            label="Section (optional)"
            :options="[
              { label: 'Whole class', value: '' },
              ...sectionsForClass.map((s) => ({ label: s.name, value: s.id })),
            ]"
          />
          <VcsSelect
            v-model="form.subjectId"
            label="Subject"
            required
            placeholder="Select subject"
            :options="subjects.map((s) => ({ label: s.name, value: s.id }))"
          />
          <label class="block space-y-1.5">
            <span class="block text-body-sm font-semibold text-text-primary">Maximum score</span>
            <input
              v-model.number="form.maxScore"
              type="number"
              min="1"
              class="h-11 w-full rounded-md border border-border-strong bg-surface px-3.5 text-body text-text-primary focus:border-brand-primary focus:outline-none focus:ring-2 focus:ring-brand-primary/25"
            />
          </label>
        </div>
        <VcsInput v-model="form.title" label="Title" required :maxlength="255" />
        <label class="block space-y-1.5">
          <span class="block text-body-sm font-semibold text-text-primary">Instructions</span>
          <textarea
            v-model="form.instructions"
            rows="4"
            class="w-full rounded-md border border-border-strong bg-surface px-3.5 py-2.5 text-body text-text-primary focus:border-brand-primary focus:outline-none focus:ring-2 focus:ring-brand-primary/25"
          />
        </label>
        <div class="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <VcsInput v-model="form.dueLocal" label="Due date" type="datetime-local" />
          <VcsSelect
            v-model="form.status"
            label="Status"
            :options="PUBLICATION_STATUSES.map((s) => ({ label: s, value: s }))"
          />
          <div v-if="form.status === 'scheduled'" class="sm:col-span-2">
            <VcsInput
              v-model="form.publishLocal"
              label="Publish at"
              type="datetime-local"
              required
              description="Students will see the assignment shortly after this time."
            />
          </div>
        </div>
        <div class="flex justify-end gap-2 pt-2">
          <VcsButton variant="secondary" @click="editOpen = false">Cancel</VcsButton>
          <VcsButton type="submit" :disabled="saving">
            {{ saving ? 'Saving…' : 'Save assignment' }}
          </VcsButton>
        </div>
      </form>
    </VcsModal>

    <!-- Staff: attachments + grading -->
    <VcsModal
      :open="manageOpen"
      :title="managing ? managing.title : 'Manage assignment'"
      size="lg"
      @close="manageOpen = false"
    >
      <div v-if="manageError" class="mb-4 rounded-md bg-danger/10 p-3 text-body-sm text-danger">{{ manageError }}</div>
      <template v-if="managing">
        <section class="mb-6">
          <h3 class="text-body-sm font-semibold text-text-primary">Attachments</h3>
          <ul v-if="managing.attachments.length" class="mt-2 divide-y divide-border-default rounded-md border border-border-default">
            <li
              v-for="att in managing.attachments"
              :key="att.id"
              class="flex items-center justify-between gap-3 px-3 py-2 text-body-sm"
            >
              <a
                :href="assignmentsApi.attachmentUrl(managing.id, att.id)"
                target="_blank"
                class="text-brand-primary hover:underline"
              >
                {{ att.fileName }}
                <span class="text-caption text-text-muted">({{ formatBytes(att.sizeBytes) }})</span>
              </a>
              <button
                class="text-caption text-danger hover:underline"
                @click="removeAttachment(att.id)"
              >
                Remove
              </button>
            </li>
          </ul>
          <p v-else class="mt-2 text-body-sm text-text-muted">No attachments yet.</p>
          <div class="mt-3 flex items-center gap-2">
            <input
              ref="attachmentInput"
              type="file"
              class="text-body-sm"
              @change="attachmentFile = ($event.target as HTMLInputElement).files?.[0] ?? null"
            />
            <VcsButton
              size="sm"
              :disabled="!attachmentFile || uploading"
              @click="uploadAttachment"
            >
              {{ uploading ? 'Uploading…' : 'Upload' }}
            </VcsButton>
          </div>
        </section>

        <section>
          <h3 class="text-body-sm font-semibold text-text-primary">
            Submissions ({{ submissions.length }})
          </h3>
          <div v-if="submissions.length === 0" class="mt-2 text-body-sm text-text-muted">
            No submissions yet.
          </div>
          <ul v-else class="mt-2 space-y-3">
            <li
              v-for="s in submissions"
              :key="s.id"
              class="rounded-md border border-border-default p-3"
            >
              <div class="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <p class="text-body-sm font-medium text-text-primary">
                    {{ s.studentName }}
                    <span class="text-caption text-text-muted">{{ s.admissionNumber }}</span>
                  </p>
                  <p class="text-caption text-text-secondary">
                    <VcsStatusBadge :status="s.status" />
                    <template v-if="s.submittedAt"> · {{ formatDue(s.submittedAt) }}</template>
                  </p>
                </div>
                <a
                  v-if="s.objectKey"
                  :href="assignmentsApi.submissionFileUrl(managing.id, s.studentId)"
                  target="_blank"
                  class="text-body-sm text-brand-primary hover:underline"
                >
                  Download {{ s.fileName }}
                </a>
              </div>
              <p v-if="s.textContent" class="mt-2 whitespace-pre-wrap rounded bg-surface-subtle p-2 text-body-sm text-text-primary">{{ s.textContent }}</p>
              <div v-if="canGrade" class="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-3">
                <input
                  :value="gradeDraft[s.id]?.score ?? (s.score ?? '')"
                  type="number"
                  min="0"
                  :max="s.maxScore"
                  :placeholder="`/${s.maxScore}`"
                  class="rounded-md border border-border-strong bg-surface px-2 py-1.5 text-body-sm text-text-primary"
                  @input="setGradeScore(s, ($event.target as HTMLInputElement).value)"
                  @focus="ensureGrade(s)"
                />
                <input
                  :value="gradeDraft[s.id]?.feedback ?? s.feedback ?? ''"
                  placeholder="Feedback (optional)"
                  class="rounded-md border border-border-strong bg-surface px-2 py-1.5 text-body-sm text-text-primary"
                  @input="setGradeFeedback(s, ($event.target as HTMLInputElement).value)"
                  @focus="ensureGrade(s)"
                />
                <VcsButton size="sm" @click="saveGrade(s)">Save grade</VcsButton>
              </div>
            </li>
          </ul>
        </section>
      </template>
    </VcsModal>

    <!-- Student: workspace -->
    <VcsModal
      :open="workOpen"
      :title="workAssignment ? workAssignment.title : 'Your work'"
      size="lg"
      @close="workOpen = false"
    >
      <div v-if="workError" class="mb-4 rounded-md bg-danger/10 p-3 text-body-sm text-danger">{{ workError }}</div>
      <template v-if="workAssignment">
        <p class="text-body-sm text-text-secondary">
          {{ subjectName(workAssignment.subjectId) }} · Due {{ formatDue(workAssignment.dueDate) }}
        </p>
        <p v-if="workAssignment.instructions" class="mt-3 whitespace-pre-wrap rounded-md bg-surface-subtle p-3 text-body-sm text-text-primary">
          {{ workAssignment.instructions }}
        </p>

        <section v-if="workDetail?.attachments?.length" class="mt-4">
          <h3 class="text-body-sm font-semibold text-text-primary">Materials</h3>
          <ul class="mt-1 space-y-1 text-body-sm">
            <li v-for="att in workDetail.attachments" :key="att.id">
              <a
                :href="assignmentsApi.attachmentUrl(workAssignment.id, att.id)"
                target="_blank"
                class="text-brand-primary hover:underline"
              >
                {{ att.fileName }}
              </a>
            </li>
          </ul>
        </section>

        <div v-if="locked" class="mt-4 rounded-md bg-success/10 p-3">
          <p class="text-body-sm font-medium text-success">
            Graded: {{ workSubmission?.score }}/{{ workAssignment.maxScore }}
          </p>
          <p v-if="workSubmission?.feedback" class="mt-1 whitespace-pre-wrap text-body-sm text-success">
            {{ workSubmission.feedback }}
          </p>
        </div>

        <template v-else>
          <label class="mt-4 block space-y-1.5">
            <span class="block text-body-sm font-semibold text-text-primary">Written work</span>
            <textarea
              v-model="workText"
              rows="6"
              class="w-full rounded-md border border-border-strong bg-surface px-3.5 py-2.5 text-body text-text-primary focus:border-brand-primary focus:outline-none focus:ring-2 focus:ring-brand-primary/25"
            />
          </label>
          <div class="mt-3">
            <p class="text-body-sm font-medium text-text-primary">File</p>
            <p v-if="workSubmission?.fileName && !workFile" class="mt-1 flex items-center gap-3 text-body-sm text-text-secondary">
              <a
                :href="assignmentsApi.mySubmissionFileUrl(workAssignment.id)"
                target="_blank"
                class="text-brand-primary hover:underline"
              >
                {{ workSubmission.fileName }}
              </a>
              <button class="text-caption text-danger hover:underline" @click="removeMyFile">Remove</button>
            </p>
            <input
              v-else
              type="file"
              class="mt-1 text-body-sm"
              @change="workFile = ($event.target as HTMLInputElement).files?.[0] ?? null"
            />
          </div>
          <div class="mt-4 flex justify-end gap-2">
            <VcsButton variant="secondary" :disabled="workBusy" @click="saveDraft">
              {{ workBusy ? 'Saving…' : 'Save draft' }}
            </VcsButton>
            <VcsButton :disabled="workBusy" @click="submitWork">
              Submit
            </VcsButton>
          </div>
        </template>
      </template>
    </VcsModal>
  </div>
</template>
