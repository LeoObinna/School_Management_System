<script setup lang="ts">
import { useAuthStore } from '~/stores/auth'
import { admissionsApi } from '~/services/admissions'
import { academicsApi } from '~/services/academics'
import { formatApiError } from '~/utils/errors'
import type {
  AcademicSession,
  AdmissionApplicationDetail,
  AdmissionApplicationListItem,
  AdmissionAssessment,
  AdmissionAssessmentResult,
  AdmissionAssessmentType,
  AdmissionIdCard,
  AdmissionOnboardingItem,
  AdmissionStatus,
  SchoolClass,
  Section,
  Term,
} from '~/shared/types'

definePageMeta({ layout: 'staff', permissions: ['admissions.view'] })

const auth = useAuthStore()
const canCreate = computed(() => auth.can('admissions.create'))
const canUpdate = computed(() => auth.can('admissions.update'))
const canReview = computed(() => auth.can('admissions.review'))
const canApprove = computed(() => auth.can('admissions.approve'))
const canReject = computed(() => auth.can('admissions.reject'))
const canViewDocs = computed(() => auth.can('admissions.documents.view'))
const canVerifyDocs = computed(() =>
  auth.can('admissions.documents.verify'),
)
const canManageDocs = computed(() =>
  auth.can('admissions.documents.manage'),
)

// ---------------------------------------------------------------------------
// Catalogs + list
// ---------------------------------------------------------------------------

const loading = ref(false)
const loadError = ref<string | null>(null)
const notice = ref<string | null>(null)
const applications = ref<AdmissionApplicationListItem[]>([])

const sessions = ref<AcademicSession[]>([])
const classes = ref<SchoolClass[]>([])
const sections = ref<Section[]>([])
const terms = ref<Term[]>([])

const page = ref(1)
const perPage = 20
const total = ref(0)
const lastPage = computed(() => Math.max(1, Math.ceil(total.value / perPage)))

const filters = reactive({
  search: '',
  status: '' as '' | AdmissionStatus,
  sessionId: '',
  intendedClassId: '',
})

const STATUS_LABELS: Record<AdmissionStatus, string> = {
  applied: 'Applied',
  documents_submitted: 'Documents submitted',
  under_review: 'Under review',
  assessment_scheduled: 'Assessment scheduled',
  assessed: 'Assessed',
  accepted: 'Accepted',
  rejected: 'Rejected',
  waitlisted: 'Waitlisted',
  admitted: 'Admitted',
  enrolled: 'Enrolled',
  withdrawn: 'Withdrawn',
}

const DECIDABLE: AdmissionStatus[] = [
  'applied',
  'documents_submitted',
  'under_review',
  'assessment_scheduled',
  'assessed',
  'waitlisted',
]
const OPEN: AdmissionStatus[] = [...DECIDABLE, 'accepted']

async function loadAll() {
  loading.value = true
  loadError.value = null
  try {
    const result = await admissionsApi.listApplications({
      page: page.value,
      perPage,
      search: filters.search || undefined,
      status: filters.status || undefined,
      sessionId: filters.sessionId || undefined,
      intendedClassId: filters.intendedClassId || undefined,
    })
    applications.value = result.data
    total.value = result.meta.total
  } catch (e) {
    loadError.value = formatApiError(e)
  } finally {
    loading.value = false
  }
}

async function loadCatalogs() {
  try {
    const [sessionPage, classPage, sectionPage, termPage] =
      await Promise.all([
        academicsApi.listSessions({ perPage: 100 }),
        academicsApi.listClasses({ perPage: 100, isActive: true }),
        academicsApi.listSections({ perPage: 100, isActive: true }),
        academicsApi.listTerms({ perPage: 100, isActive: true }),
      ])
    sessions.value = sessionPage.data
    classes.value = classPage.data
    sections.value = sectionPage.data
    terms.value = termPage.data
  } catch {
    // Catalog failure should not block the list screen.
  }
}

function applyFilters() {
  page.value = 1
  void loadAll()
}

watch(
  () => [filters.status, filters.sessionId, filters.intendedClassId],
  () => applyFilters(),
)

onMounted(() => {
  void loadCatalogs()
  void loadAll()
})

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function fmtDate(value: string | null): string {
  return value ? new Date(value).toLocaleDateString('en-NG') : '—'
}

function fmtDateTime(value: string | null): string {
  return value ? new Date(value).toLocaleString('en-NG') : '—'
}

function askNotes(title: string, required: boolean): string | null {
  if (typeof window === 'undefined') return null
  const notes = window.prompt(
    required
      ? `${title}\nReason / notes are required:`
      : `${title}\nNotes (optional):`,
    '',
  )
  if (notes === null) return null
  const trimmed = notes.trim()
  if (required && !trimmed) return null
  return trimmed
}

function refreshDetail(detail: AdmissionApplicationDetail) {
  selected.value = detail
}

// ---------------------------------------------------------------------------
// Application create / edit modal
// ---------------------------------------------------------------------------

const formModalOpen = ref(false)
const editingId = ref<string | null>(null)
const formSaving = ref(false)
const formError = ref<string | null>(null)
const appForm = reactive({
  sessionId: '',
  intendedClassId: '',
  firstName: '',
  lastName: '',
  otherNames: '',
  gender: '' as '' | 'male' | 'female' | 'other',
  dateOfBirth: '',
  nationality: '',
  guardianName: '',
  guardianPhone: '',
  guardianEmail: '',
  address: '',
  previousSchool: '',
})

function resetAppForm() {
  Object.assign(appForm, {
    sessionId: '',
    intendedClassId: '',
    firstName: '',
    lastName: '',
    otherNames: '',
    gender: '',
    dateOfBirth: '',
    nationality: '',
    guardianName: '',
    guardianPhone: '',
    guardianEmail: '',
    address: '',
    previousSchool: '',
  })
}

function openCreate() {
  editingId.value = null
  resetAppForm()
  appForm.sessionId = filters.sessionId
  appForm.intendedClassId = filters.intendedClassId
  formError.value = null
  formModalOpen.value = true
}

function openEdit(row: AdmissionApplicationListItem) {
  editingId.value = row.id
  Object.assign(appForm, {
    sessionId: row.sessionId ?? '',
    intendedClassId: row.intendedClassId ?? '',
    firstName: row.firstName,
    lastName: row.lastName,
    otherNames: row.otherNames ?? '',
    gender: row.gender ?? '',
    dateOfBirth: row.dateOfBirth ?? '',
    nationality: row.nationality ?? '',
    guardianName: row.guardianName ?? '',
    guardianPhone: row.guardianPhone ?? '',
    guardianEmail: row.guardianEmail ?? '',
    address: row.address ?? '',
    previousSchool: row.previousSchool ?? '',
  })
  formError.value = null
  formModalOpen.value = true
}

async function submitAppForm() {
  formSaving.value = true
  formError.value = null
  const body = {
    sessionId: appForm.sessionId || null,
    intendedClassId: appForm.intendedClassId || null,
    firstName: appForm.firstName.trim(),
    lastName: appForm.lastName.trim(),
    otherNames: appForm.otherNames.trim() || null,
    gender: appForm.gender || null,
    dateOfBirth: appForm.dateOfBirth || null,
    nationality: appForm.nationality.trim() || null,
    guardianName: appForm.guardianName.trim() || null,
    guardianPhone: appForm.guardianPhone.trim() || null,
    guardianEmail: appForm.guardianEmail.trim() || null,
    address: appForm.address.trim() || null,
    previousSchool: appForm.previousSchool.trim() || null,
  }
  try {
    if (editingId.value) {
      await admissionsApi.updateApplication(editingId.value, body)
    } else {
      await admissionsApi.createApplication(body)
    }
    formModalOpen.value = false
    await loadAll()
  } catch (e) {
    formError.value = formatApiError(e)
  } finally {
    formSaving.value = false
  }
}

// ---------------------------------------------------------------------------
// Detail drawer
// ---------------------------------------------------------------------------

const detailOpen = ref(false)
const detailLoading = ref(false)
const selected = ref<AdmissionApplicationDetail | null>(null)
const idCards = ref<AdmissionIdCard[]>([])
const canManageIdCards = computed(() => auth.can('id_cards.manage'))

async function loadIdCards(studentId: string): Promise<void> {
  try {
    idCards.value = (await admissionsApi.listIdCards(studentId)).cards
  } catch {
    // id_cards.view may not be granted; the rest of the drawer still works.
    idCards.value = []
  }
}

async function openDetail(row: AdmissionApplicationListItem) {
  detailOpen.value = true
  detailLoading.value = true
  selected.value = null
  idCards.value = []
  try {
    selected.value = await admissionsApi.getApplication(row.id)
    if (selected.value.admittedStudentId) {
      await loadIdCards(selected.value.admittedStudentId)
    }
  } catch (e) {
    loadError.value = formatApiError(e)
    detailOpen.value = false
  } finally {
    detailLoading.value = false
  }
}

const ID_CARD_NEXT: Record<string, string> = {
  requested: 'approved',
  approved: 'printed',
  printed: 'issued',
}

async function advanceIdCard(card: AdmissionIdCard, status: string): Promise<void> {
  try {
    await admissionsApi.updateIdCard(card.id, {
      status: status as AdmissionIdCard['status'],
    })
    if (selected.value?.admittedStudentId) {
      await loadIdCards(selected.value.admittedStudentId)
    }
  } catch (e) {
    loadError.value = formatApiError(e)
  }
}

async function runAction(
  fn: () => Promise<AdmissionApplicationDetail>,
  confirmMessage?: string,
) {
  if (confirmMessage && !window.confirm(confirmMessage)) return
  try {
    refreshDetail(await fn())
    await loadAll()
  } catch (e) {
    loadError.value = formatApiError(e)
  }
}

function markReviewed() {
  if (!selected.value) return
  const notes = askNotes('Mark this application as under review?', false)
  if (notes === null) return
  void runAction(() =>
    admissionsApi.review(selected.value!.id, notes ? { notes } : {}),
  )
}

function approve() {
  if (!selected.value) return
  const notes = askNotes('Accept this application?', true)
  if (notes === null) return
  void runAction(() =>
    admissionsApi.approve(selected.value!.id, { decisionNotes: notes }),
  )
}

function reject() {
  if (!selected.value) return
  const notes = askNotes('Reject this application? This records a decision.', true)
  if (notes === null) return
  void runAction(() =>
    admissionsApi.reject(selected.value!.id, { decisionNotes: notes }),
  )
}

function waitlist() {
  if (!selected.value) return
  const notes = askNotes('Add this application to the waitlist?', false)
  if (notes === null) return
  void runAction(() =>
    admissionsApi.waitlist(
      selected.value!.id,
      notes ? { decisionNotes: notes } : {},
    ),
  )
}

function withdraw() {
  if (!selected.value) return
  const notes = askNotes(
    'Withdraw this application? This cannot be undone.',
    false,
  )
  if (notes === null) return
  void runAction(() =>
    admissionsApi.withdraw(
      selected.value!.id,
      notes ? { decisionNotes: notes } : {},
    ),
  )
}

// ---------------------------------------------------------------------------
// Assessments
// ---------------------------------------------------------------------------

const ASSESSMENT_TYPES: { value: AdmissionAssessmentType; label: string }[] = [
  { value: 'exam', label: 'Entrance exam' },
  { value: 'interview', label: 'Interview' },
  { value: 'test', label: 'Placement test' },
  { value: 'other', label: 'Other' },
]
const ASSESSMENT_RESULTS: {
  value: AdmissionAssessmentResult
  label: string
}[] = [
  { value: 'pass', label: 'Pass' },
  { value: 'fail', label: 'Fail' },
  { value: 'consider', label: 'Consider' },
]

const assessmentModalOpen = ref(false)
const assessmentSaving = ref(false)
const assessmentError = ref<string | null>(null)
const editingAssessmentId = ref<string | null>(null)
const assessmentForm = reactive({
  title: '',
  assessmentType: 'interview' as AdmissionAssessmentType,
  scheduledAt: '',
  score: '',
  result: '' as '' | AdmissionAssessmentResult,
  notes: '',
})

function toLocalInput(iso: string | null): string {
  if (!iso) return ''
  const d = new Date(iso)
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`
}

function openAddAssessment() {
  editingAssessmentId.value = null
  Object.assign(assessmentForm, {
    title: '',
    assessmentType: 'interview',
    scheduledAt: '',
    score: '',
    result: '',
    notes: '',
  })
  assessmentError.value = null
  assessmentModalOpen.value = true
}

function openEditAssessment(a: AdmissionAssessment) {
  editingAssessmentId.value = a.id
  Object.assign(assessmentForm, {
    title: a.title,
    assessmentType: (a.assessmentType ?? 'other') as AdmissionAssessmentType,
    scheduledAt: toLocalInput(a.scheduledAt),
    score: a.score ?? '',
    result: a.result ?? '',
    notes: a.notes ?? '',
  })
  assessmentError.value = null
  assessmentModalOpen.value = true
}

async function submitAssessment() {
  if (!selected.value) return
  assessmentSaving.value = true
  assessmentError.value = null
  const body = {
    title: assessmentForm.title.trim(),
    assessmentType: assessmentForm.assessmentType,
    scheduledAt: assessmentForm.scheduledAt
      ? new Date(assessmentForm.scheduledAt).toISOString()
      : null,
    score: assessmentForm.score.trim() || null,
    result: assessmentForm.result || null,
    notes: assessmentForm.notes.trim() || null,
  }
  try {
    const detail = editingAssessmentId.value
      ? await admissionsApi.updateAssessment(
          selected.value.id,
          editingAssessmentId.value,
          body,
        )
      : await admissionsApi.addAssessment(selected.value.id, body)
    refreshDetail(detail)
    assessmentModalOpen.value = false
    await loadAll()
  } catch (e) {
    assessmentError.value = formatApiError(e)
  } finally {
    assessmentSaving.value = false
  }
}

async function removeAssessment(a: AdmissionAssessment) {
  if (!selected.value) return
  if (!window.confirm(`Delete assessment "${a.title}"?`)) return
  try {
    refreshDetail(
      await admissionsApi.deleteAssessment(selected.value.id, a.id),
    )
    await loadAll()
  } catch (e) {
    loadError.value = formatApiError(e)
  }
}

// ---------------------------------------------------------------------------
// Documents
// ---------------------------------------------------------------------------

const DOCUMENT_TYPES = [
  'Birth certificate',
  'Previous report card / transcript',
  'Passport photograph',
  'Recommendation letter',
  'Immunization record',
  'Other',
]

const uploadType = ref<string>(DOCUMENT_TYPES[0] ?? 'Other')
const uploadFile = ref<File | null>(null)
const uploading = ref(false)
const uploadError = ref<string | null>(null)

function onFileChange(event: Event) {
  const input = event.target as HTMLInputElement
  uploadFile.value = input.files?.[0] ?? null
}

async function submitUpload() {
  if (!selected.value) return
  if (!uploadFile.value) {
    uploadError.value = 'Choose a file to upload.'
    return
  }
  uploading.value = true
  uploadError.value = null
  const file = uploadFile.value
  const form = new FormData()
  form.append('documentType', uploadType.value)
  form.append('file', file)
  try {
    refreshDetail(
      await admissionsApi.uploadDocument(selected.value.id, form),
    )
    uploadFile.value = null
    await loadAll()
  } catch (e) {
    uploadError.value = formatApiError(e)
  } finally {
    uploading.value = false
  }
}

async function removeDocument(documentId: string, fileName: string) {
  if (!selected.value) return
  if (!window.confirm(`Delete document "${fileName}"? The stored file will be removed.`)) {
    return
  }
  try {
    const detail = await admissionsApi.deleteDocument(
      selected.value.id,
      documentId,
    )
    refreshDetail(detail)
    await loadAll()
  } catch (e) {
    loadError.value = formatApiError(e)
  }
}

function fmtBytes(value: number | null): string {
  if (!value) return ''
  if (value < 1024) return `${value} B`
  if (value < 1024 * 1024) return `${(value / 1024).toFixed(0)} KB`
  return `${(value / (1024 * 1024)).toFixed(1)} MB`
}

// ---------------------------------------------------------------------------
// Enrollment conversion
// ---------------------------------------------------------------------------

const enrollModalOpen = ref(false)
const enrollSaving = ref(false)
const enrollError = ref<string | null>(null)
const enrollForm = reactive({
  admissionNumber: '',
  sessionId: '',
  classId: '',
  sectionId: '',
  termId: '',
  rollNumber: '',
  enrollmentDate: '',
  createGuardianParent: false,
  provisionGuardianAccounts: true,
  studentEmail: '',
  provisionStudentAccount: true,
})

const enrollSections = computed(() =>
  sections.value.filter((s) => s.classId === enrollForm.classId),
)
const enrollTerms = computed(() =>
  terms.value.filter((t) => t.sessionId === enrollForm.sessionId),
)

function today(): string {
  const d = new Date()
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
}

function openEnroll() {
  if (!selected.value) return
  const app = selected.value
  enrollForm.admissionNumber = ''
  enrollForm.sessionId = app.sessionId ?? sessions.value[0]?.id ?? ''
  enrollForm.classId = app.intendedClassId ?? classes.value[0]?.id ?? ''
  enrollForm.sectionId = ''
  enrollForm.termId = ''
  enrollForm.rollNumber = ''
  enrollForm.enrollmentDate = today()
  enrollForm.createGuardianParent = Boolean(app.guardianName)
  enrollForm.provisionGuardianAccounts = true
  enrollForm.studentEmail = ''
  enrollForm.provisionStudentAccount = true
  enrollError.value = null
  enrollModalOpen.value = true
}

async function submitEnroll() {
  if (!selected.value) return
  enrollSaving.value = true
  enrollError.value = null
  try {
    const admissionNumber = enrollForm.admissionNumber.trim()
    const result = await admissionsApi.enroll(selected.value.id, {
      // Leave the number out entirely so the server allocates the next
      // never-reused campus/year value.
      ...(admissionNumber ? { admissionNumber } : {}),
      sessionId: enrollForm.sessionId,
      classId: enrollForm.classId,
      sectionId: enrollForm.sectionId || null,
      termId: enrollForm.termId || null,
      rollNumber: enrollForm.rollNumber.trim() || null,
      enrollmentDate: enrollForm.enrollmentDate,
      createGuardianParent: enrollForm.createGuardianParent,
      provisionGuardianAccounts: enrollForm.provisionGuardianAccounts,
      studentEmail: enrollForm.studentEmail.trim() || null,
      provisionStudentAccount: enrollForm.provisionStudentAccount,
    })
    enrollModalOpen.value = false
    detailOpen.value = false
    notice.value = `Enrolled ${result.student.firstName} ${result.student.lastName} as ${result.admissionNumber}.`
    await loadAll()
  } catch (e) {
    enrollError.value = formatApiError(e)
  } finally {
    enrollSaving.value = false
  }
}

// ---------------------------------------------------------------------------
// Phase 2: guardians, offer / acceptance and onboarding
// ---------------------------------------------------------------------------

const canManageGuardians = computed(() =>
  auth.can('admissions.guardians.manage'),
)
const canManageOffers = computed(() => auth.can('admissions.offers.manage'))
const canManageOnboarding = computed(() =>
  auth.can('admissions.onboarding.manage'),
)

async function reloadDetail(): Promise<void> {
  if (!selected.value) return
  selected.value = await admissionsApi.getApplication(selected.value.id)
  if (selected.value.admittedStudentId) {
    await loadIdCards(selected.value.admittedStudentId)
  }
}

const guardianFormOpen = ref(false)
const guardianSaving = ref(false)
const guardianError = ref<string | null>(null)
const guardianForm = reactive({
  firstName: '',
  lastName: '',
  relationship: 'guardian',
  phone: '',
  email: '',
  canPickup: true,
})

async function submitGuardian(): Promise<void> {
  if (!selected.value) return
  if (!guardianForm.firstName.trim() || !guardianForm.lastName.trim()) {
    guardianError.value = 'First and last name are required.'
    return
  }
  guardianSaving.value = true
  guardianError.value = null
  try {
    await admissionsApi.addGuardian(selected.value.id, {
      firstName: guardianForm.firstName.trim(),
      lastName: guardianForm.lastName.trim(),
      relationship: guardianForm.relationship,
      phone: guardianForm.phone.trim() || null,
      email: guardianForm.email.trim() || null,
      canPickup: guardianForm.canPickup,
    })
    guardianForm.firstName = ''
    guardianForm.lastName = ''
    guardianForm.phone = ''
    guardianForm.email = ''
    guardianForm.canPickup = true
    guardianFormOpen.value = false
    await reloadDetail()
    notice.value = 'Guardian added.'
  } catch (e) {
    guardianError.value = formatApiError(e)
  } finally {
    guardianSaving.value = false
  }
}

async function retireGuardian(guardianId: string): Promise<void> {
  if (!selected.value) return
  try {
    await admissionsApi.deactivateGuardian(selected.value.id, guardianId)
    await reloadDetail()
    notice.value = 'Guardian deactivated.'
  } catch (e) {
    loadError.value = formatApiError(e)
  }
}

async function verifyDocument(
  documentId: string,
  status: 'verified' | 'rejected',
): Promise<void> {
  if (!selected.value) return
  try {
    selected.value = await admissionsApi.verifyDocument(
      selected.value.id,
      documentId,
      { status },
    )
    notice.value = `Document marked ${status}.`
  } catch (e) {
    loadError.value = formatApiError(e)
  }
}

const offerFormOpen = ref(false)
const offerSaving = ref(false)
const offerError = ref<string | null>(null)
const offerForm = reactive({
  sessionId: '',
  expiresOn: '',
  feeNaira: '',
  notes: '',
})

function datePlusDays(days: number): string {
  const d = new Date()
  d.setDate(d.getDate() + days)
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
}

function openOfferForm(): void {
  if (!selected.value) return
  offerForm.sessionId = selected.value.sessionId ?? sessions.value[0]?.id ?? ''
  offerForm.expiresOn = datePlusDays(14)
  offerForm.feeNaira = ''
  offerForm.notes = ''
  offerError.value = null
  offerFormOpen.value = true
}

async function submitOffer(): Promise<void> {
  if (!selected.value) return
  if (!offerForm.sessionId || !offerForm.expiresOn) {
    offerError.value = 'Session and expiry date are required.'
    return
  }
  offerSaving.value = true
  offerError.value = null
  try {
    await admissionsApi.issueOffer(selected.value.id, {
      sessionId: offerForm.sessionId,
      expiresAt: `${offerForm.expiresOn}T23:59:59.000Z`,
      acceptanceFeeKobo: Math.round(Number(offerForm.feeNaira || 0) * 100),
      notes: offerForm.notes.trim() || null,
    })
    offerFormOpen.value = false
    await reloadDetail()
    notice.value = 'Admission offer issued.'
  } catch (e) {
    offerError.value = formatApiError(e)
  } finally {
    offerSaving.value = false
  }
}

async function answerOffer(decision: 'accept' | 'decline'): Promise<void> {
  if (!selected.value) return
  if (decision === 'decline' && !confirm('Record that the offer was declined?')) {
    return
  }
  try {
    await (decision === 'accept'
      ? admissionsApi.acceptOffer(selected.value.id)
      : admissionsApi.declineOffer(selected.value.id))
    await reloadDetail()
    notice.value =
      decision === 'accept' ? 'Offer acceptance recorded.' : 'Offer decline recorded.'
  } catch (e) {
    loadError.value = formatApiError(e)
  }
}

const onboardingSaving = ref<string | null>(null)
const onboardingError = ref<string | null>(null)

async function toggleOnboarding(item: AdmissionOnboardingItem): Promise<void> {
  onboardingSaving.value = item.id
  onboardingError.value = null
  try {
    await admissionsApi.updateOnboarding(item.id, {
      status: item.status === 'completed' ? 'pending' : 'completed',
    })
    await reloadDetail()
  } catch (e) {
    onboardingError.value = formatApiError(e)
  } finally {
    onboardingSaving.value = null
  }
}
</script>

<template>
  <div class="space-y-6">
    <VcsPageHeader
      title="Admissions"
      description="Applications, documents, assessments and enrollment conversion."
    >
      <template v-if="canCreate" #actions>
        <VcsButton @click="openCreate">New application</VcsButton>
      </template>
    </VcsPageHeader>

    <p
      v-if="notice"
      class="rounded-md bg-success/10 p-3 text-body-sm text-success"
      @click="notice = null"
    >
      {{ notice }}
    </p>
    <p v-if="loadError" class="rounded-md bg-danger/10 p-3 text-body-sm text-danger">
      {{ loadError }}
    </p>

    <!-- Filters -->
    <form class="flex flex-wrap items-end gap-3" @submit.prevent="applyFilters">
      <VcsInput
        v-model="filters.search"
        label="Search"
        type="search"
        placeholder="Search name, application no., guardian…"
        class="w-full sm:w-72"
      />
      <VcsSelect
        v-model="filters.status"
        label="Status"
        :options="[
          { label: 'All statuses', value: '' },
          ...Object.entries(STATUS_LABELS).map(([value, label]) => ({ label, value })),
        ]"
        class="w-full sm:w-48"
      />
      <VcsSelect
        v-model="filters.sessionId"
        label="Session"
        :options="[
          { label: 'All sessions', value: '' },
          ...sessions.map((s) => ({ label: s.name, value: s.id })),
        ]"
        class="w-full sm:w-48"
      />
      <VcsSelect
        v-model="filters.intendedClassId"
        label="Intended class"
        :options="[
          { label: 'All intended classes', value: '' },
          ...classes.map((c) => ({ label: c.name, value: c.id })),
        ]"
        class="w-full sm:w-48"
      />
      <VcsButton type="submit" variant="secondary">Search</VcsButton>
    </form>

    <VcsCard v-if="loading" flush>
      <div class="p-6">
        <VcsLoadingState variant="rows" :count="4" label="Loading applications" />
      </div>
    </VcsCard>
    <VcsCard v-else-if="applications.length === 0" flush>
      <VcsEmptyState title="No applications found." />
    </VcsCard>
    <VcsTable v-else>
      <template #caption>Admission applications</template>
      <template #header>
        <tr>
          <th scope="col">Application</th>
          <th scope="col">Applicant</th>
          <th scope="col">Intended</th>
          <th scope="col">Status</th>
          <th scope="col">Files</th>
          <th scope="col">Created</th>
          <th scope="col" class="text-right"><span class="sr-only">Actions</span></th>
        </tr>
      </template>
      <tr v-for="a in applications" :key="a.id">
        <td class="whitespace-nowrap font-mono text-caption text-text-muted">
          {{ a.applicationNumber }}
        </td>
        <td>
          <button class="font-medium text-brand-primary hover:underline" @click="openDetail(a)">
            {{ a.applicantName }}
          </button>
          <p v-if="a.previousSchool" class="text-caption text-text-muted">
            {{ a.previousSchool }}
          </p>
        </td>
        <td class="text-text-secondary">
          {{ a.className ?? '—' }}
          <span v-if="a.sessionName" class="block text-caption text-text-muted">{{ a.sessionName }}</span>
        </td>
        <td>
          <VcsStatusBadge :status="a.status" />
        </td>
        <td class="text-caption text-text-muted">
          {{ a.documentCount }} doc<span v-if="a.assessmentCount !== 0"> · {{ a.assessmentCount }} assess.</span>
        </td>
        <td class="whitespace-nowrap text-caption text-text-muted">
          {{ fmtDate(a.createdAt) }}
        </td>
        <td class="text-right">
          <button
            v-if="canUpdate && OPEN.includes(a.status)"
            class="text-caption text-text-secondary hover:text-text-primary hover:underline"
            @click="openEdit(a)"
          >
            Edit
          </button>
        </td>
      </tr>
    </VcsTable>

    <div
      v-if="total > 0"
      class="flex flex-wrap items-center justify-between gap-3 text-body-sm text-text-secondary"
    >
      <span>{{ total }} application(s) · page {{ page }} of {{ lastPage }}</span>
      <div class="flex gap-2">
        <VcsButton
          size="sm"
          variant="secondary"
          :disabled="page <= 1"
          @click="page--; void loadAll()"
        >
          Previous
        </VcsButton>
        <VcsButton
          size="sm"
          variant="secondary"
          :disabled="page >= lastPage"
          @click="page++; void loadAll()"
        >
          Next
        </VcsButton>
      </div>
    </div>

    <!-- Create / edit application -->
    <VcsModal
      :open="formModalOpen"
      :title="editingId ? 'Edit application' : 'New application'"
      size="lg"
      @close="formModalOpen = false"
    >
      <form class="space-y-4" @submit.prevent="submitAppForm">
        <p v-if="formError" class="rounded-md bg-danger/10 p-3 text-body-sm text-danger">
          {{ formError }}
        </p>
        <div class="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <VcsInput v-model="appForm.firstName" label="First name" required :maxlength="150" />
          <VcsInput v-model="appForm.lastName" label="Last name" required :maxlength="150" />
          <VcsInput v-model="appForm.otherNames" label="Other names" :maxlength="150" />
          <VcsInput v-model="appForm.dateOfBirth" label="Date of birth" type="date" />
          <VcsSelect
            v-model="appForm.gender"
            label="Gender"
            :options="[
              { label: 'Unspecified', value: '' },
              { label: 'Male', value: 'male' },
              { label: 'Female', value: 'female' },
              { label: 'Other', value: 'other' },
            ]"
          />
          <VcsInput v-model="appForm.nationality" label="Nationality" :maxlength="100" />
          <VcsSelect
            v-model="appForm.sessionId"
            label="Academic session"
            :options="[
              { label: 'None', value: '' },
              ...sessions.map((s) => ({ label: s.name, value: s.id })),
            ]"
          />
          <VcsSelect
            v-model="appForm.intendedClassId"
            label="Intended class"
            :options="[
              { label: 'None', value: '' },
              ...classes.map((c) => ({ label: c.name, value: c.id })),
            ]"
          />
          <VcsInput v-model="appForm.guardianName" label="Guardian name" :maxlength="255" />
          <VcsInput v-model="appForm.guardianPhone" label="Guardian phone" :maxlength="50" />
          <VcsInput
            v-model="appForm.guardianEmail"
            label="Guardian email"
            type="email"
            :maxlength="255"
          />
          <VcsInput v-model="appForm.previousSchool" label="Previous school" :maxlength="255" />
        </div>
        <label class="block space-y-1.5">
          <span class="block text-body-sm font-semibold text-text-primary">Address</span>
          <textarea
            v-model="appForm.address"
            rows="2"
            maxlength="2000"
            class="w-full rounded-md border border-border-strong bg-surface px-3.5 py-2.5 text-body text-text-primary focus:border-brand-primary focus:outline-none focus:ring-2 focus:ring-brand-primary/25"
          />
        </label>
      </form>
      <template #footer>
        <VcsButton variant="secondary" @click="formModalOpen = false">Cancel</VcsButton>
        <VcsButton :loading="formSaving" @click="submitAppForm">
          {{ formSaving ? 'Saving…' : 'Save application' }}
        </VcsButton>
      </template>
    </VcsModal>

    <!-- Detail -->
    <VcsModal
      :open="detailOpen"
      :title="selected ? `Application ${selected.applicationNumber}` : 'Application'"
      size="lg"
      @close="detailOpen = false"
    >
      <div v-if="detailLoading">
        <VcsLoadingState variant="text" :count="4" label="Loading application" />
      </div>
      <div v-else-if="selected" class="space-y-6">
        <div class="flex flex-wrap items-center gap-3">
          <VcsStatusBadge :status="selected.status" />
          <span class="text-body-sm text-text-secondary">
            {{ selected.firstName }} {{ selected.lastName }}
            <template v-if="selected.sessionName"> · {{ selected.sessionName }}</template>
            <template v-if="selected.className"> · {{ selected.className }}</template>
          </span>
        </div>

        <!-- Workflow actions -->
        <div class="flex flex-wrap gap-2 border-b border-border-default pb-4">
          <VcsButton
            v-if="canReview && DECIDABLE.includes(selected.status)"
            size="sm"
            variant="secondary"
            @click="markReviewed"
          >
            Mark reviewed
          </VcsButton>
          <VcsButton
            v-if="canApprove && DECIDABLE.includes(selected.status)"
            size="sm"
            @click="approve"
          >
            Accept
          </VcsButton>
          <VcsButton
            v-if="canReject && DECIDABLE.includes(selected.status)"
            size="sm"
            variant="danger"
            @click="reject"
          >
            Reject
          </VcsButton>
          <VcsButton
            v-if="canReview && ['applied','documents_submitted','under_review','assessment_scheduled','assessed'].includes(selected.status)"
            size="sm"
            variant="secondary"
            @click="waitlist"
          >
            Waitlist
          </VcsButton>
          <VcsButton
            v-if="canApprove && ['accepted','waitlisted'].includes(selected.status)"
            size="sm"
            @click="openEnroll"
          >
            Enroll student
          </VcsButton>
          <VcsButton
            v-if="canUpdate && OPEN.includes(selected.status)"
            size="sm"
            variant="ghost"
            @click="withdraw"
          >
            Withdraw
          </VcsButton>
        </div>

        <!-- Applicant + guardian -->
        <div class="grid grid-cols-1 gap-6 text-body-sm sm:grid-cols-2">
          <div>
            <h3 class="mb-2 text-caption font-semibold uppercase tracking-wide text-text-muted">Applicant</h3>
            <dl class="space-y-1 text-text-primary">
              <div class="flex justify-between gap-2"><dt class="text-text-muted">Other names</dt><dd>{{ selected.otherNames || '—' }}</dd></div>
              <div class="flex justify-between gap-2"><dt class="text-text-muted">Date of birth</dt><dd>{{ fmtDate(selected.dateOfBirth) }}</dd></div>
              <div class="flex justify-between gap-2"><dt class="text-text-muted">Gender</dt><dd>{{ selected.gender || '—' }}</dd></div>
              <div class="flex justify-between gap-2"><dt class="text-text-muted">Nationality</dt><dd>{{ selected.nationality || '—' }}</dd></div>
              <div class="flex justify-between gap-2"><dt class="text-text-muted">Previous school</dt><dd>{{ selected.previousSchool || '—' }}</dd></div>
              <div class="flex justify-between gap-2"><dt class="text-text-muted">Address</dt><dd class="text-right">{{ selected.address || '—' }}</dd></div>
            </dl>
          </div>
          <div>
            <h3 class="mb-2 text-caption font-semibold uppercase tracking-wide text-text-muted">Guardian</h3>
            <dl class="space-y-1 text-text-primary">
              <div class="flex justify-between gap-2"><dt class="text-text-muted">Name</dt><dd>{{ selected.guardianName || '—' }}</dd></div>
              <div class="flex justify-between gap-2"><dt class="text-text-muted">Phone</dt><dd>{{ selected.guardianPhone || '—' }}</dd></div>
              <div class="flex justify-between gap-2"><dt class="text-text-muted">Email</dt><dd>{{ selected.guardianEmail || '—' }}</dd></div>
            </dl>
            <dl class="mt-4 space-y-1 text-caption text-text-muted">
              <div>Reviewed: {{ fmtDateTime(selected.reviewedAt) }}</div>
              <div>Decided: {{ fmtDateTime(selected.decidedAt) }}</div>
            </dl>
          </div>
        </div>

        <p
          v-if="selected.decisionNotes"
          class="rounded-md bg-surface-subtle p-3 text-body-sm text-text-secondary"
        >
          <span class="font-medium text-text-primary">Decision notes:</span>
          {{ selected.decisionNotes }}
        </p>

        <!-- Offer and acceptance (Phase 2) -->
        <section>
          <div class="mb-2 flex items-center justify-between">
            <h3 class="text-caption font-semibold uppercase tracking-wide text-text-muted">
              Offer &amp; acceptance
            </h3>
            <VcsButton
              v-if="canManageOffers && !offerFormOpen && ['accepted','waitlisted'].includes(selected.status) && selected.offer?.status !== 'accepted'"
              size="sm"
              variant="secondary"
              @click="openOfferForm"
            >
              {{ selected.offer ? 'Re-issue offer' : 'Issue offer' }}
            </VcsButton>
          </div>

          <div
            v-if="selected.offer"
            class="rounded-md border border-border-default px-3 py-2 text-body-sm"
          >
            <dl class="grid grid-cols-1 gap-x-6 gap-y-1 sm:grid-cols-2">
              <div class="flex justify-between gap-2">
                <dt class="text-text-muted">Status</dt>
                <dd class="font-medium capitalize text-text-primary">{{ selected.offer.status }}</dd>
              </div>
              <div class="flex justify-between gap-2">
                <dt class="text-text-muted">Acceptance fee</dt>
                <dd class="text-text-primary">
                  ₦{{ (selected.offer.acceptanceFeeKobo / 100).toLocaleString('en-NG') }}
                </dd>
              </div>
              <div class="flex justify-between gap-2">
                <dt class="text-text-muted">Expires</dt>
                <dd class="text-text-primary">{{ fmtDateTime(selected.offer.expiresAt) }}</dd>
              </div>
              <div class="flex justify-between gap-2">
                <dt class="text-text-muted">Responded</dt>
                <dd class="text-text-primary">{{ fmtDateTime(selected.offer.respondedAt) }}</dd>
              </div>
              <div v-if="selected.offer.invoiceNumber" class="flex justify-between gap-2 sm:col-span-2">
                <dt class="text-text-muted">Acceptance invoice</dt>
                <dd class="text-text-primary">
                  {{ selected.offer.invoiceNumber }}
                  <span class="text-text-muted">· {{ selected.offer.invoiceStatus }}</span>
                  <template v-if="selected.offer.invoiceBalanceKobo !== null">
                    · balance ₦{{ (selected.offer.invoiceBalanceKobo / 100).toLocaleString('en-NG') }}
                  </template>
                </dd>
              </div>
            </dl>
            <div
              v-if="canManageOffers && selected.offer.status === 'issued'"
              class="mt-3 flex gap-2 border-t border-border-default pt-3"
            >
              <VcsButton size="sm" @click="answerOffer('accept')">Record acceptance</VcsButton>
              <VcsButton size="sm" variant="secondary" @click="answerOffer('decline')">
                Record decline
              </VcsButton>
            </div>
          </div>
          <p v-else class="text-body-sm text-text-muted">
            No offer has been issued yet.
          </p>

          <div
            v-if="offerFormOpen"
            class="mt-3 space-y-3 rounded-md border border-border-default p-3"
          >
            <p v-if="offerError" class="text-body-sm text-danger">{{ offerError }}</p>
            <div class="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <VcsSelect
                v-model="offerForm.sessionId"
                label="Session"
                :options="sessions.map((s) => ({ label: s.name, value: s.id }))"
              />
              <VcsInput v-model="offerForm.expiresOn" label="Expires on" type="date" />
              <VcsInput
                v-model="offerForm.feeNaira"
                label="Acceptance fee (₦)"
                type="number"
                min="0"
              />
            </div>
            <VcsInput v-model="offerForm.notes" label="Notes" :maxlength="5000" />
            <div class="flex gap-2">
              <VcsButton :loading="offerSaving" size="sm" @click="submitOffer">
                {{ offerSaving ? 'Issuing…' : 'Issue offer' }}
              </VcsButton>
              <VcsButton size="sm" variant="secondary" @click="offerFormOpen = false">
                Cancel
              </VcsButton>
            </div>
          </div>
        </section>

        <!-- Guardians (Phase 2) -->
        <section>
          <div class="mb-2 flex items-center justify-between">
            <h3 class="text-caption font-semibold uppercase tracking-wide text-text-muted">
              Guardians ({{ selected.guardians.length }})
            </h3>
            <VcsButton
              v-if="canManageGuardians && !guardianFormOpen"
              size="sm"
              variant="secondary"
              @click="guardianFormOpen = true"
            >
              Add guardian
            </VcsButton>
          </div>

          <ul
            v-if="selected.guardians.length"
            class="divide-y divide-border-default rounded-md border border-border-default text-body-sm"
          >
            <li
              v-for="guardian in selected.guardians"
              :key="guardian.id"
              class="flex items-start justify-between gap-3 px-3 py-2"
            >
              <div>
                <p class="font-medium text-text-primary">
                  {{ guardian.firstName }} {{ guardian.lastName }}
                  <span class="ml-1 text-caption font-normal text-text-muted">
                    {{ guardian.relationship }}
                  </span>
                  <span
                    v-if="guardian.isPrimary"
                    class="ml-1 rounded bg-brand-primary/10 px-1.5 text-caption text-brand-primary"
                  >
                    Primary
                  </span>
                  <span v-if="!guardian.isActive" class="ml-1 text-caption text-danger">
                    Inactive
                  </span>
                </p>
                <p class="text-caption text-text-muted">
                  {{ guardian.phone || 'No phone' }} · {{ guardian.email || 'No email' }}
                  <template v-if="guardian.canPickup"> · Authorised pick-up</template>
                </p>
              </div>
              <button
                v-if="canManageGuardians && guardian.isActive"
                class="text-caption text-danger hover:underline"
                @click="retireGuardian(guardian.id)"
              >
                Deactivate
              </button>
            </li>
          </ul>
          <p v-else class="text-body-sm text-text-muted">
            No guardians captured yet. The original guardian fields are used until one is added.
          </p>

          <div
            v-if="guardianFormOpen"
            class="mt-3 space-y-3 rounded-md border border-border-default p-3"
          >
            <p v-if="guardianError" class="text-body-sm text-danger">{{ guardianError }}</p>
            <div class="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <VcsInput v-model="guardianForm.firstName" label="First name" :maxlength="150" />
              <VcsInput v-model="guardianForm.lastName" label="Last name" :maxlength="150" />
              <VcsSelect
                v-model="guardianForm.relationship"
                label="Relationship"
                :options="[
                  { label: 'Guardian', value: 'guardian' },
                  { label: 'Mother', value: 'mother' },
                  { label: 'Father', value: 'father' },
                  { label: 'Other', value: 'other' },
                ]"
              />
              <VcsInput v-model="guardianForm.phone" label="Phone" :maxlength="50" />
              <VcsInput
                v-model="guardianForm.email"
                label="Email"
                type="email"
                :maxlength="255"
              />
            </div>
            <label class="flex items-center gap-2 text-body-sm text-text-secondary">
              <input
                v-model="guardianForm.canPickup"
                type="checkbox"
                class="h-4 w-4 accent-brand-primary"
              >
              Authorised to collect the child
            </label>
            <div class="flex gap-2">
              <VcsButton :loading="guardianSaving" size="sm" @click="submitGuardian">
                {{ guardianSaving ? 'Saving…' : 'Add guardian' }}
              </VcsButton>
              <VcsButton size="sm" variant="secondary" @click="guardianFormOpen = false">
                Cancel
              </VcsButton>
            </div>
          </div>
        </section>

        <!-- Onboarding checklist (Phase 2) -->
        <section v-if="selected.onboardingItems.length">
          <h3 class="mb-2 text-caption font-semibold uppercase tracking-wide text-text-muted">
            Onboarding checklist
          </h3>
          <p v-if="onboardingError" class="mb-2 text-body-sm text-danger">
            {{ onboardingError }}
          </p>
          <ul class="divide-y divide-border-default rounded-md border border-border-default text-body-sm">
            <li
              v-for="item in selected.onboardingItems"
              :key="item.id"
              class="flex items-center justify-between gap-3 px-3 py-2"
            >
              <div>
                <p class="font-medium text-text-primary">{{ item.label }}</p>
                <p class="text-caption capitalize text-text-muted">
                  {{ item.status.replace('_', ' ') }}
                  <template v-if="item.completedAt"> · {{ fmtDate(item.completedAt) }}</template>
                </p>
              </div>
              <VcsButton
                v-if="canManageOnboarding"
                size="sm"
                variant="secondary"
                :loading="onboardingSaving === item.id"
                @click="toggleOnboarding(item)"
              >
                {{ item.status === 'completed' ? 'Reopen' : 'Mark done' }}
              </VcsButton>
            </li>
          </ul>
        </section>

        <!-- ID cards (Phase 2) -->
        <section v-if="idCards.length">
          <h3 class="mb-2 text-caption font-semibold uppercase tracking-wide text-text-muted">
            ID cards
          </h3>
          <ul class="divide-y divide-border-default rounded-md border border-border-default text-body-sm">
            <li
              v-for="card in idCards"
              :key="card.id"
              class="flex items-center justify-between gap-3 px-3 py-2"
            >
              <div>
                <p class="font-medium text-text-primary">{{ card.cardNumber }}</p>
                <p class="text-caption capitalize text-text-muted">
                  {{ card.ownerType }} · {{ card.status }}
                </p>
              </div>
              <div v-if="canManageIdCards" class="flex gap-2">
                <VcsButton
                  v-if="ID_CARD_NEXT[card.status]"
                  size="sm"
                  variant="secondary"
                  @click="advanceIdCard(card, ID_CARD_NEXT[card.status] ?? '')"
                >
                  Mark {{ ID_CARD_NEXT[card.status] }}
                </VcsButton>
                <VcsButton
                  v-if="!['revoked','expired'].includes(card.status)"
                  size="sm"
                  variant="ghost"
                  @click="advanceIdCard(card, 'revoked')"
                >
                  Revoke
                </VcsButton>
              </div>
            </li>
          </ul>
        </section>

        <!-- Documents -->
        <section>
          <div class="mb-2 flex items-center justify-between">
            <h3 class="text-caption font-semibold uppercase tracking-wide text-text-muted">
              Documents ({{ selected.documents.length }})
            </h3>
          </div>
          <ul
            v-if="selected.documents.length"
            class="divide-y divide-border-default rounded-md border border-border-default text-body-sm"
          >
            <li
              v-for="doc in selected.documents"
              :key="doc.id"
              class="flex items-center justify-between gap-3 px-3 py-2"
            >
              <div>
                <p class="font-medium text-text-primary">{{ doc.documentType }}</p>
                <p class="text-caption text-text-muted">
                  {{ doc.fileName }}<template v-if="doc.sizeBytes"> · {{ fmtBytes(doc.sizeBytes) }}</template> · {{ fmtDate(doc.uploadedAt) }}
                  · <span class="capitalize">{{ doc.checkStatus }}</span>
                </p>
              </div>
              <div class="flex items-center gap-3 text-body-sm">
                <template v-if="canVerifyDocs">
                  <button
                    class="font-medium text-success hover:underline"
                    @click="verifyDocument(doc.id, 'verified')"
                  >
                    Verify
                  </button>
                  <button
                    class="font-medium text-danger hover:underline"
                    @click="verifyDocument(doc.id, 'rejected')"
                  >
                    Reject
                  </button>
                </template>
                <a
                  v-if="canViewDocs"
                  :href="admissionsApi.documentUrl(selected.id, doc.id)"
                  target="_blank"
                  class="font-medium text-brand-primary hover:underline"
                >
                  Download
                </a>
                <button
                  v-if="canManageDocs"
                  class="text-danger hover:underline"
                  @click="removeDocument(doc.id, doc.fileName)"
                >
                  Delete
                </button>
              </div>
            </li>
          </ul>
          <p v-else class="text-body-sm text-text-muted">No documents uploaded yet.</p>

          <div
            v-if="canManageDocs && OPEN.includes(selected.status)"
            class="mt-3 flex flex-wrap items-end gap-3"
          >
            <VcsSelect
              v-model="uploadType"
              label="Type"
              :options="DOCUMENT_TYPES.map((t) => ({ label: t, value: t }))"
              class="w-full sm:w-56"
            />
            <input
              type="file"
              class="text-body-sm text-text-secondary"
              @change="onFileChange"
            >
            <VcsButton :loading="uploading" size="sm" @click="submitUpload">
              {{ uploading ? 'Uploading…' : 'Upload' }}
            </VcsButton>
            <p v-if="uploadError" class="w-full text-body-sm text-danger">{{ uploadError }}</p>
            <p class="w-full text-caption text-text-muted">
              PDF, images, Office documents, text or ZIP · up to 10 MB.
            </p>
          </div>
        </section>

        <!-- Assessments -->
        <section>
          <div class="mb-2 flex items-center justify-between">
            <h3 class="text-caption font-semibold uppercase tracking-wide text-text-muted">
              Assessments / interviews ({{ selected.assessments.length }})
            </h3>
            <VcsButton
              v-if="canUpdate && OPEN.includes(selected.status)"
              size="sm"
              variant="secondary"
              @click="openAddAssessment"
            >
              Add assessment
            </VcsButton>
          </div>
          <ul v-if="selected.assessments.length" class="space-y-2">
            <li
              v-for="a in selected.assessments"
              :key="a.id"
              class="rounded-md border border-border-default px-3 py-2 text-body-sm"
            >
              <div class="flex items-center justify-between gap-2">
                <p class="font-medium text-text-primary">
                  {{ a.title }}
                  <span class="ml-1 text-caption font-normal text-text-muted">
                    {{ ASSESSMENT_TYPES.find((t) => t.value === a.assessmentType)?.label ?? 'Assessment' }}
                  </span>
                </p>
                <div v-if="canUpdate && OPEN.includes(selected.status)" class="flex gap-3 text-caption">
                  <button class="text-text-secondary hover:text-text-primary hover:underline" @click="openEditAssessment(a)">Edit</button>
                  <button class="text-danger hover:underline" @click="removeAssessment(a)">Delete</button>
                </div>
              </div>
              <p class="mt-1 text-caption text-text-secondary">
                Scheduled: {{ a.scheduledAt ? fmtDateTime(a.scheduledAt) : '—' }}
                <template v-if="a.score"> · Score: {{ a.score }}</template>
                <template v-if="a.result">
                  · Result: {{ ASSESSMENT_RESULTS.find((r) => r.value === a.result)?.label ?? a.result }}
                </template>
              </p>
              <p v-if="a.notes" class="mt-1 text-caption text-text-secondary">{{ a.notes }}</p>
            </li>
          </ul>
          <p v-else class="text-body-sm text-text-muted">No assessments scheduled.</p>
        </section>
      </div>
    </VcsModal>

    <!-- Assessment form -->
    <VcsModal
      :open="assessmentModalOpen"
      :title="editingAssessmentId ? 'Edit assessment' : 'Add assessment / interview'"
      @close="assessmentModalOpen = false"
    >
      <form class="space-y-4" @submit.prevent="submitAssessment">
        <p v-if="assessmentError" class="rounded-md bg-danger/10 p-3 text-body-sm text-danger">
          {{ assessmentError }}
        </p>
        <VcsInput
          v-model="assessmentForm.title"
          label="Title"
          required
          :maxlength="150"
        />
        <div class="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <VcsSelect
            v-model="assessmentForm.assessmentType"
            label="Type"
            :options="ASSESSMENT_TYPES"
          />
          <VcsInput
            v-model="assessmentForm.scheduledAt"
            label="Scheduled at"
            type="datetime-local"
          />
          <VcsInput
            v-model="assessmentForm.score"
            label="Score"
            :maxlength="50"
          />
          <VcsSelect
            v-model="assessmentForm.result"
            label="Result"
            :options="[
              { label: 'Pending', value: '' },
              ...ASSESSMENT_RESULTS,
            ]"
          />
        </div>
        <label class="block space-y-1.5">
          <span class="block text-body-sm font-semibold text-text-primary">Notes</span>
          <textarea
            v-model="assessmentForm.notes"
            rows="3"
            maxlength="2000"
            class="w-full rounded-md border border-border-strong bg-surface px-3.5 py-2.5 text-body text-text-primary focus:border-brand-primary focus:outline-none focus:ring-2 focus:ring-brand-primary/25"
          />
        </label>
      </form>
      <template #footer>
        <VcsButton variant="secondary" @click="assessmentModalOpen = false">Cancel</VcsButton>
        <VcsButton :loading="assessmentSaving" @click="submitAssessment">
          {{ assessmentSaving ? 'Saving…' : 'Save assessment' }}
        </VcsButton>
      </template>
    </VcsModal>

    <!-- Enroll conversion -->
    <VcsModal
      :open="enrollModalOpen"
      title="Convert to enrolled student"
      @close="enrollModalOpen = false"
    >
      <form class="space-y-4" @submit.prevent="submitEnroll">
        <p v-if="enrollError" class="rounded-md bg-danger/10 p-3 text-body-sm text-danger">
          {{ enrollError }}
        </p>
        <p class="text-body-sm text-text-secondary">
          This creates the student record, guardian links, parent invitations, an active
          enrollment, the onboarding checklist and ID-card requests in one transaction.
        </p>
        <VcsInput
          v-model="enrollForm.admissionNumber"
          label="Admission number (optional)"
          :maxlength="50"
        />
        <p class="text-caption text-text-muted">
          Leave blank to allocate the next never-reused campus/year number.
        </p>
        <div class="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <VcsSelect
            v-model="enrollForm.sessionId"
            label="Session"
            required
            :options="sessions.map((s) => ({ label: s.name, value: s.id }))"
          />
          <VcsSelect
            v-model="enrollForm.classId"
            label="Class"
            required
            :options="classes.map((c) => ({ label: c.name, value: c.id }))"
          />
          <VcsSelect
            v-model="enrollForm.sectionId"
            label="Section"
            :options="[
              { label: 'None', value: '' },
              ...enrollSections.map((s) => ({ label: s.name, value: s.id })),
            ]"
          />
          <VcsSelect
            v-model="enrollForm.termId"
            label="Term"
            :options="[
              { label: 'None', value: '' },
              ...enrollTerms.map((t) => ({ label: t.name, value: t.id })),
            ]"
          />
          <VcsInput v-model="enrollForm.rollNumber" label="Roll number" :maxlength="50" />
          <VcsInput
            v-model="enrollForm.enrollmentDate"
            label="Enrollment date"
            type="date"
            required
          />
        </div>
        <label
          v-if="selected?.guardianName"
          class="flex items-center gap-2 text-body-sm text-text-secondary"
        >
          <input
            v-model="enrollForm.createGuardianParent"
            type="checkbox"
            class="h-4 w-4 accent-brand-primary"
          >
          Create a guardian parent record for {{ selected.guardianName }} and link the student
        </label>
        <label class="flex items-center gap-2 text-body-sm text-text-secondary">
          <input
            v-model="enrollForm.provisionGuardianAccounts"
            type="checkbox"
            class="h-4 w-4 accent-brand-primary"
          >
          Invite guardians to the parent portal (by email, or by phone for guardians without email)
        </label>
        <VcsInput
          v-model="enrollForm.studentEmail"
          label="Student email (optional)"
          type="email"
          placeholder="student@example.com"
        />
        <label class="flex items-center gap-2 text-body-sm text-text-secondary">
          <input
            v-model="enrollForm.provisionStudentAccount"
            type="checkbox"
            class="h-4 w-4 accent-brand-primary"
          >
          Email a one-time student portal invitation when an address is provided
        </label>
      </form>
      <template #footer>
        <VcsButton variant="secondary" @click="enrollModalOpen = false">Cancel</VcsButton>
        <VcsButton :loading="enrollSaving" @click="submitEnroll">
          {{ enrollSaving ? 'Enrolling…' : 'Enroll student' }}
        </VcsButton>
      </template>
    </VcsModal>
  </div>
</template>
