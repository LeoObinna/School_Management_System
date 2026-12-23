<script setup lang="ts">
/**
 * Security & safety console (requirements §5.5 / §6.3 / §6.4 / §19).
 *
 * One operational surface for the gate: staff attendance, student
 * drop-off/pick-up against approved pick-up persons, visitors,
 * incidents, emergency alerts/head-counts and the live campus list.
 * Every action is server-authorized; this page only hides controls the
 * caller cannot use.
 */
import { useAuthStore } from '~/stores/auth'
import { securityApi } from '~/services/security'
import { peopleApi } from '~/services/people'
import { academicsApi } from '~/services/academics'
import { formatApiError } from '~/utils/errors'
import type {
  AttendanceGateCrossCheck,
  CampusPresence,
  EmergencyAlertItem,
  IncidentReportItem,
  IncidentSeverity,
  PickupAuthorizationItem,
  PickupQrCredential,
  SecurityOverview,
  StaffGateLogListItem,
  StaffHoursReconciliation,
  StudentGateLogListItem,
  VisitorLogItem,
  VisitorPreRegistrationItem,
} from '~/shared/types'

definePageMeta({ layout: 'staff', permissions: ['security.view'] })

const auth = useAuthStore()
const canGate = computed(() => auth.can('security.gate.manage'))
const canStudentGate = computed(() => auth.can('security.student_gate.manage'))
const canPickup = computed(() => auth.can('security.pickup.manage'))
const canVisitors = computed(() => auth.can('security.visitors.manage'))
const canIncidents = computed(() => auth.can('security.incidents.manage'))
const canEmergency = computed(() => auth.can('security.emergency.manage'))

type Tab =
  | 'gate'
  | 'pickup'
  | 'visitors'
  | 'incidents'
  | 'emergency'
  | 'campus'
  | 'hours'
const tab = ref<Tab>('gate')

const overview = ref<SecurityOverview | null>(null)
const campus = ref<CampusPresence | null>(null)
const loading = ref(false)
const actionError = ref<string | null>(null)
const actionNotice = ref<string | null>(null)

const staffLogs = ref<StaffGateLogListItem[]>([])
const studentLogs = ref<StudentGateLogListItem[]>([])
const pickups = ref<PickupAuthorizationItem[]>([])
const visitors = ref<VisitorLogItem[]>([])
const incidents = ref<IncidentReportItem[]>([])
const activeEmergency = ref<EmergencyAlertItem | null>(null)
const crossCheck = ref<AttendanceGateCrossCheck | null>(null)
const preRegistrations = ref<VisitorPreRegistrationItem[]>([])
const qrCredential = ref<PickupQrCredential | null>(null)
const qrOpen = ref(false)
const hours = ref<StaffHoursReconciliation | null>(null)

// Select option sources ------------------------------------------------
const teacherOptions = ref<Array<{ label: string; value: string }>>([])
const staffOptions = ref<Array<{ label: string; value: string }>>([])
const studentOptions = ref<Array<{ label: string; value: string }>>([])
const classOptions = ref<Array<{ label: string; value: string }>>([])

async function loadOptions() {
  try {
    const [teachers, staff, students, classes] = await Promise.all([
      peopleApi.listTeachers({ perPage: 100 }),
      peopleApi.listStaff({ perPage: 100 }),
      peopleApi.listStudents({ perPage: 100 }),
      academicsApi.listClasses({ perPage: 100 }),
    ])
    teacherOptions.value = teachers.data.map((t) => ({
      label: `${t.firstName} ${t.lastName} (${t.staffNumber})`,
      value: t.id,
    }))
    staffOptions.value = staff.data.map((s) => ({
      label: `${s.firstName} ${s.lastName} (${s.staffNumber})`,
      value: s.id,
    }))
    studentOptions.value = students.data.map((s) => ({
      label: `${s.firstName} ${s.lastName} (${s.admissionNumber})`,
      value: s.id,
    }))
    classOptions.value = classes.data.map((c) => ({
      label: c.name,
      value: c.id,
    }))
  } catch {
    // Options are best-effort; forms stay usable with empty selects.
  }
}

async function loadOverview() {
  try {
    overview.value = await securityApi.overview()
  } catch {
    overview.value = null
  }
  try {
    activeEmergency.value = (await securityApi.emergency.list({ status: 'active' }))
      .data[0] ?? null
  } catch {
    activeEmergency.value = null
  }
}

function flash(message: string) {
  actionNotice.value = message
  actionError.value = null
}

async function run(action: () => Promise<unknown>, notice: string) {
  loading.value = true
  actionError.value = null
  actionNotice.value = null
  try {
    await action()
    flash(notice)
    await Promise.all([loadOverview(), refreshTab()])
  } catch (e) {
    actionError.value = formatApiError(e)
  } finally {
    loading.value = false
  }
}

// ---------------------------------------------------------------------
// Tab data
// ---------------------------------------------------------------------
async function loadGate() {
  const [staff, students, check] = await Promise.all([
    securityApi.staffGate.list({ perPage: 50, order: 'desc' }),
    securityApi.studentGate.list({ perPage: 50, order: 'desc' }),
    securityApi.attendanceCrossCheck(),
  ])
  staffLogs.value = staff.data
  studentLogs.value = students.data
  crossCheck.value = check
}

async function loadPickups() {
  pickups.value = (await securityApi.pickup.list({ perPage: 100, order: 'desc' })).data
}

async function loadVisitors() {
  visitors.value = (await securityApi.visitors.list({ perPage: 100, order: 'desc' })).data
  preRegistrations.value = (
    await securityApi.visitorPreRegistrations.list({ perPage: 100 })
  ).data
}

async function loadHours() {
  const to = new Date()
  const from = new Date(to.getTime() - 29 * 86_400_000)
  hours.value = await securityApi.staffHours({
    from: from.toISOString().slice(0, 10),
    to: to.toISOString().slice(0, 10),
  })
}

async function loadIncidents() {
  incidents.value = (await securityApi.incidents.list({ perPage: 100, order: 'desc' })).data
}

async function loadCampus() {
  campus.value = await securityApi.campus()
}

async function refreshTab() {
  try {
    if (tab.value === 'gate') await loadGate()
    else if (tab.value === 'pickup') await loadPickups()
    else if (tab.value === 'visitors') await loadVisitors()
    else if (tab.value === 'incidents') await loadIncidents()
    else if (tab.value === 'campus') await loadCampus()
    else if (tab.value === 'hours') await loadHours()
  } catch (e) {
    actionError.value = formatApiError(e)
  }
}

function selectTab(next: Tab) {
  tab.value = next
  actionError.value = null
  actionNotice.value = null
  void refreshTab()
}

onMounted(async () => {
  loading.value = true
  try {
    await Promise.all([loadOverview(), loadOptions(), loadGate()])
  } finally {
    loading.value = false
  }
})

// ---------------------------------------------------------------------
// Staff gate form
// ---------------------------------------------------------------------
const staffGateForm = reactive({
  personType: 'teacher' as 'teacher' | 'staff',
  personId: '',
  direction: 'in' as 'in' | 'out',
  method: 'scan' as 'scan' | 'manual',
})

async function submitStaffGate() {
  if (!staffGateForm.personId) {
    actionError.value = 'Select a staff member first.'
    return
  }
  await run(
    () =>
      securityApi.staffGate.create({
        personType: staffGateForm.personType,
        teacherId:
          staffGateForm.personType === 'teacher' ? staffGateForm.personId : null,
        staffProfileId:
          staffGateForm.personType === 'staff' ? staffGateForm.personId : null,
        direction: staffGateForm.direction,
        method: staffGateForm.method,
      }),
    'Gate scan recorded.',
  )
  staffGateForm.personId = ''
}

// ---------------------------------------------------------------------
// Student gate form
// ---------------------------------------------------------------------
const studentGateForm = reactive({
  studentId: '',
  direction: 'in' as 'in' | 'out',
  pickupAuthorizationId: '',
})

const approvedPickupsForStudent = computed(() =>
  pickups.value.filter(
    (p) => p.studentId === studentGateForm.studentId && p.status === 'approved',
  ),
)

async function submitStudentGate() {
  if (!studentGateForm.studentId) {
    actionError.value = 'Select a student first.'
    return
  }
  if (studentGateForm.direction === 'out' && !studentGateForm.pickupAuthorizationId) {
    actionError.value = 'Pick up requires an approved pick-up person.'
    return
  }
  await run(
    () =>
      securityApi.studentGate.create({
        studentId: studentGateForm.studentId,
        direction: studentGateForm.direction,
        method: 'scan',
        pickupAuthorizationId:
          studentGateForm.direction === 'out'
            ? studentGateForm.pickupAuthorizationId
            : null,
      }),
    'Student gate movement recorded.',
  )
  studentGateForm.studentId = ''
  studentGateForm.pickupAuthorizationId = ''
}

// ---------------------------------------------------------------------
// Pick-up authorisations
// ---------------------------------------------------------------------
const pickupFormOpen = ref(false)
const pickupPhoto = ref<File | null>(null)
const pickupForm = reactive({
  studentId: '',
  name: '',
  relationship: '',
  phone: '',
  isOneTime: false,
})

function openPickupForm() {
  Object.assign(pickupForm, {
    studentId: '',
    name: '',
    relationship: '',
    phone: '',
    isOneTime: false,
  })
  pickupPhoto.value = null
  pickupFormOpen.value = true
}

function onPickupPhoto(e: Event) {
  const input = e.target as HTMLInputElement
  pickupPhoto.value = input.files?.[0] ?? null
}

async function submitPickup() {
  if (!pickupForm.studentId || !pickupForm.name.trim()) {
    actionError.value = 'Student and name are required.'
    return
  }
  loading.value = true
  actionError.value = null
  try {
    const created = await securityApi.pickup.create({
      studentId: pickupForm.studentId,
      name: pickupForm.name,
      relationship: pickupForm.relationship || 'Guardian',
      phone: pickupForm.phone || '',
      isOneTime: pickupForm.isOneTime,
    })
    if (pickupPhoto.value) {
      const form = new FormData()
      form.append('file', pickupPhoto.value)
      await securityApi.pickup.uploadPhoto(created.id, form)
    }
    pickupFormOpen.value = false
    flash('Pick-up person added — awaiting verification.')
    await Promise.all([loadOverview(), loadPickups()])
  } catch (e) {
    actionError.value = formatApiError(e)
  } finally {
    loading.value = false
  }
}

async function reviewPickup(item: PickupAuthorizationItem, status: 'approved' | 'rejected' | 'revoked') {
  await run(
    () => securityApi.pickup.review(item.id, { status }),
    `Pick-up person ${status}.`,
  )
}

// Guard verifies a parent-supplied PIN at the gate.
const codeToVerify = ref('')
const verifiedPickup = ref<PickupAuthorizationItem | null>(null)
const verifying = ref(false)

async function verifyCode() {
  if (!codeToVerify.value.trim()) return
  verifying.value = true
  actionError.value = null
  verifiedPickup.value = null
  try {
    verifiedPickup.value = await securityApi.pickup.verify(codeToVerify.value.trim())
  } catch (e) {
    actionError.value = formatApiError(e)
  } finally {
    verifying.value = false
  }
}

// ---------------------------------------------------------------------
// Visitors
// ---------------------------------------------------------------------
const visitorFormOpen = ref(false)
const visitorForm = reactive({
  visitorName: '',
  phone: '',
  organization: '',
  purpose: '',
  hostName: '',
  badgeNumber: '',
})

function openVisitorForm() {
  Object.assign(visitorForm, {
    visitorName: '',
    phone: '',
    organization: '',
    purpose: '',
    hostName: '',
    badgeNumber: '',
  })
  visitorFormOpen.value = true
}

async function submitVisitor() {
  if (!visitorForm.visitorName.trim() || !visitorForm.purpose.trim()) {
    actionError.value = 'Visitor name and purpose are required.'
    return
  }
  loading.value = true
  actionError.value = null
  try {
    await securityApi.visitors.create({
      visitorName: visitorForm.visitorName,
      phone: visitorForm.phone || '',
      organization: visitorForm.organization || null,
      purpose: visitorForm.purpose,
      hostName: visitorForm.hostName || null,
      badgeNumber: visitorForm.badgeNumber || null,
    })
    visitorFormOpen.value = false
    flash('Visitor checked in.')
    await Promise.all([loadOverview(), loadVisitors()])
  } catch (e) {
    actionError.value = formatApiError(e)
  } finally {
    loading.value = false
  }
}

async function checkoutVisitor(item: VisitorLogItem) {
  await run(() => securityApi.visitors.checkout(item.id), 'Visitor checked out.')
}

// ---------------------------------------------------------------------
// Visitor pre-registration (§5.5)
// ---------------------------------------------------------------------
const preRegFormOpen = ref(false)
const preRegForm = reactive({
  visitorName: '',
  phone: '',
  organization: '',
  purpose: '',
  hostName: '',
  expectedAt: '',
  notes: '',
})

function openPreRegForm() {
  Object.assign(preRegForm, {
    visitorName: '',
    phone: '',
    organization: '',
    purpose: '',
    hostName: '',
    expectedAt: '',
    notes: '',
  })
  preRegFormOpen.value = true
}

async function submitPreRegistration() {
  if (!preRegForm.visitorName.trim() || !preRegForm.purpose.trim() || !preRegForm.expectedAt) {
    actionError.value = 'Name, purpose and expected time are required.'
    return
  }
  loading.value = true
  actionError.value = null
  try {
    await securityApi.visitorPreRegistrations.create({
      visitorName: preRegForm.visitorName.trim(),
      phone: preRegForm.phone || undefined,
      organization: preRegForm.organization || undefined,
      purpose: preRegForm.purpose.trim(),
      hostName: preRegForm.hostName.trim() || 'Front desk',
      expectedAt: new Date(preRegForm.expectedAt).toISOString(),
      notes: preRegForm.notes || undefined,
    })
    preRegFormOpen.value = false
    flash('Visitor pre-registered.')
    await loadVisitors()
  } catch (e) {
    actionError.value = formatApiError(e)
  } finally {
    loading.value = false
  }
}

async function checkInPreRegistration(item: VisitorPreRegistrationItem) {
  await run(
    () => securityApi.visitorPreRegistrations.checkIn(item.id),
    'Visitor checked in.',
  )
}

async function cancelPreRegistration(item: VisitorPreRegistrationItem) {
  await run(
    () => securityApi.visitorPreRegistrations.cancel(item.id),
    'Pre-registration cancelled.',
  )
}

// ---------------------------------------------------------------------
// Pick-up QR credential (§5.5)
// ---------------------------------------------------------------------
async function issueQr(item: PickupAuthorizationItem) {
  loading.value = true
  actionError.value = null
  try {
    qrCredential.value = await securityApi.pickup.issueQr(item.id)
    qrOpen.value = true
  } catch (e) {
    actionError.value = formatApiError(e)
  } finally {
    loading.value = false
  }
}

// ---------------------------------------------------------------------
// Emergency parent broadcast (§6)
// ---------------------------------------------------------------------
async function notifyParents() {
  if (!activeEmergency.value) return
  await run(
    () => securityApi.emergency.notifyParents(activeEmergency.value!.id),
    'Parents notified.',
  )
}

// ---------------------------------------------------------------------
// Incidents
// ---------------------------------------------------------------------
const incidentFormOpen = ref(false)
const incidentPhoto = ref<File | null>(null)
const incidentForm = reactive({
  title: '',
  description: '',
  severity: 'medium' as IncidentSeverity,
  location: '',
  escalated: false,
})

function openIncidentForm() {
  Object.assign(incidentForm, {
    title: '',
    description: '',
    severity: 'medium',
    location: '',
    escalated: false,
  })
  incidentPhoto.value = null
  incidentFormOpen.value = true
}

function onIncidentPhoto(e: Event) {
  const input = e.target as HTMLInputElement
  incidentPhoto.value = input.files?.[0] ?? null
}

async function submitIncident() {
  if (!incidentForm.title.trim() || !incidentForm.description.trim()) {
    actionError.value = 'Incident title and description are required.'
    return
  }
  loading.value = true
  actionError.value = null
  try {
    const created = await securityApi.incidents.create({
      title: incidentForm.title,
      description: incidentForm.description,
      severity: incidentForm.severity,
      location: incidentForm.location || null,
      escalated: incidentForm.escalated,
    })
    if (incidentPhoto.value) {
      const form = new FormData()
      form.append('file', incidentPhoto.value)
      await securityApi.incidents.uploadPhoto(created.id, form)
    }
    incidentFormOpen.value = false
    flash('Incident recorded.')
    await Promise.all([loadOverview(), loadIncidents()])
  } catch (e) {
    actionError.value = formatApiError(e)
  } finally {
    loading.value = false
  }
}

async function resolveIncident(item: IncidentReportItem) {
  const notes = window.prompt('Resolution notes (optional):') ?? null
  await run(
    () => securityApi.incidents.update(item.id, { status: 'resolved', resolutionNotes: notes }),
    'Incident resolved.',
  )
}

// ---------------------------------------------------------------------
// Emergency
// ---------------------------------------------------------------------
const emergencyFormOpen = ref(false)
const emergencyForm = reactive({
  type: 'fire' as 'fire' | 'lockdown' | 'medical' | 'other',
  message: '',
})

function openEmergencyForm() {
  Object.assign(emergencyForm, { type: 'fire', message: '' })
  emergencyFormOpen.value = true
}

async function triggerEmergency() {
  if (!emergencyForm.message.trim()) {
    actionError.value = 'Describe the emergency.'
    return
  }
  await run(
    () => securityApi.emergency.create({ type: emergencyForm.type, message: emergencyForm.message }),
    'Emergency alert triggered.',
  )
  emergencyFormOpen.value = false
}

async function resolveEmergency() {
  if (!activeEmergency.value) return
  await run(
    () => securityApi.emergency.resolve(activeEmergency.value!.id),
    'Emergency resolved.',
  )
}

const headcountForm = reactive({ classId: '', expectedCount: '0', presentCount: '0' })

async function submitHeadcount() {
  if (!activeEmergency.value || !headcountForm.classId) {
    actionError.value = 'Select a class and an active emergency.'
    return
  }
  await run(
    () =>
      securityApi.emergency.headcount(activeEmergency.value!.id, {
        classId: headcountForm.classId,
        expectedCount: Number(headcountForm.expectedCount) || 0,
        presentCount: Number(headcountForm.presentCount) || 0,
      }),
    'Head-count confirmed.',
  )
  headcountForm.classId = ''
  headcountForm.expectedCount = '0'
  headcountForm.presentCount = '0'
}

// ---------------------------------------------------------------------
// Formatting helpers
// ---------------------------------------------------------------------
function fmtDateTime(value: string | null): string {
  return value ? new Date(value).toLocaleString('en-NG') : '—'
}

const TABS: Array<{ id: Tab; label: string }> = [
  { id: 'gate', label: 'Gate' },
  { id: 'pickup', label: 'Pick-up' },
  { id: 'visitors', label: 'Visitors' },
  { id: 'incidents', label: 'Incidents' },
  { id: 'emergency', label: 'Emergency' },
  { id: 'campus', label: 'On campus' },
  { id: 'hours', label: 'Staff hours' },
]
</script>

<template>
  <div class="space-y-6">
    <VcsPageHeader
      title="Security & safety"
      description="Gate attendance, drop-off and pick-up, visitors, incidents and emergencies."
    >
      <template #actions>
        <VcsButton
          v-if="canEmergency && !activeEmergency"
          variant="danger"
          @click="openEmergencyForm"
        >
          Trigger emergency
        </VcsButton>
        <VcsButton variant="secondary" @click="loadOverview">Refresh</VcsButton>
      </template>
    </VcsPageHeader>

    <p v-if="actionError" class="rounded-md bg-danger/10 p-3 text-body-sm text-danger">
      {{ actionError }}
    </p>
    <p v-if="actionNotice" class="rounded-md bg-success/10 p-3 text-body-sm text-success">
      {{ actionNotice }}
    </p>

    <!-- Overview -->
    <div class="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
      <VcsStatCard label="Staff checked in" :value="overview?.staffCheckedIn ?? '—'" />
      <VcsStatCard label="Late today" :value="overview?.staffLate ?? '—'" />
      <VcsStatCard label="Early departures" :value="overview?.staffEarlyDepartures ?? '—'" />
      <VcsStatCard label="Staff hours today" :value="overview?.staffHoursWorked ?? '—'" />
      <VcsStatCard label="Students on campus" :value="overview?.studentsOnCampus ?? '—'" />
      <VcsStatCard label="Visitors on site" :value="overview?.visitorsOnSite ?? '—'" />
      <VcsStatCard label="Open incidents" :value="overview?.openIncidents ?? '—'" />
      <VcsStatCard label="Pending pick-ups" :value="overview?.pendingPickupAuthorizations ?? '—'" />
    </div>

    <div
      v-if="activeEmergency"
      class="rounded-lg border border-danger/40 bg-danger/10 p-4"
      role="alert"
    >
      <p class="font-semibold text-danger">
        ACTIVE EMERGENCY — {{ activeEmergency.type.toUpperCase() }}
      </p>
      <p class="mt-1 text-body-sm text-text-primary">{{ activeEmergency.message }}</p>
      <p class="mt-1 text-body-sm text-text-muted">
        Started {{ fmtDateTime(activeEmergency.startedAt) }} ·
        {{ activeEmergency.headcounts.length }} class head-count(s) confirmed
      </p>
      <VcsButton v-if="canEmergency" class="mt-3" variant="danger" @click="resolveEmergency">
        Resolve emergency
      </VcsButton>
    </div>

    <!-- Tabs -->
    <div class="flex flex-wrap gap-2 border-b border-border-default pb-2">
      <button
        v-for="t in TABS"
        :key="t.id"
        type="button"
        class="rounded-md px-3 py-1.5 text-body-sm"
        :class="tab === t.id ? 'bg-brand-primary text-text-inverse' : 'text-text-secondary hover:bg-surface-muted'"
        @click="selectTab(t.id)"
      >
        {{ t.label }}
      </button>
    </div>

    <VcsLoadingState v-if="loading" variant="rows" :count="4" />

    <!-- Gate -->
    <div v-else-if="tab === 'gate'" class="space-y-6">
      <div class="grid gap-4 lg:grid-cols-2">
        <VcsCard v-if="canGate">
          <h2 class="text-h5 text-text-primary">Staff check-in / out</h2>
          <div class="mt-3 grid gap-3 sm:grid-cols-2">
            <VcsSelect
              v-model="staffGateForm.personType"
              label="Staff type"
              :options="[
                { label: 'Teacher', value: 'teacher' },
                { label: 'Other staff', value: 'staff' },
              ]"
            />
            <VcsSelect
              v-model="staffGateForm.personId"
              label="Staff member"
              :options="[
                { label: '— Select —', value: '' },
                ...(staffGateForm.personType === 'teacher' ? teacherOptions : staffOptions),
              ]"
            />
            <VcsSelect
              v-model="staffGateForm.direction"
              label="Direction"
              :options="[
                { label: 'In', value: 'in' },
                { label: 'Out', value: 'out' },
              ]"
            />
            <VcsSelect
              v-model="staffGateForm.method"
              label="Method"
              :options="[
                { label: 'ID scan', value: 'scan' },
                { label: 'Manual entry', value: 'manual' },
              ]"
            />
          </div>
          <VcsButton class="mt-3" :loading="loading" @click="submitStaffGate">
            Record staff movement
          </VcsButton>
        </VcsCard>

        <VcsCard v-if="canStudentGate">
          <h2 class="text-h5 text-text-primary">Student drop-off / pick-up</h2>
          <div class="mt-3 grid gap-3 sm:grid-cols-2">
            <VcsSelect
              v-model="studentGateForm.studentId"
              label="Student"
              :options="[{ label: '— Select —', value: '' }, ...studentOptions]"
            />
            <VcsSelect
              v-model="studentGateForm.direction"
              label="Direction"
              :options="[
                { label: 'Drop-off (in)', value: 'in' },
                { label: 'Pick-up (out)', value: 'out' },
              ]"
            />
            <VcsSelect
              v-if="studentGateForm.direction === 'out'"
              v-model="studentGateForm.pickupAuthorizationId"
              label="Approved pick-up person"
              :options="[
                { label: '— Select —', value: '' },
                ...approvedPickupsForStudent.map((p) => ({
                  label: `${p.name} (${p.relationship})`,
                  value: p.id,
                })),
              ]"
            />
          </div>
          <VcsButton class="mt-3" :loading="loading" @click="submitStudentGate">
            Record student movement
          </VcsButton>
        </VcsCard>
      </div>

      <VcsCard>
        <h2 class="text-h5 text-text-primary">Recent staff gate log</h2>
        <VcsTable class="mt-3">
          <template #caption>Recent staff gate movements</template>
          <template #header>
            <tr>
              <th scope="col">Staff</th>
              <th scope="col">Direction</th>
              <th scope="col">Method</th>
              <th scope="col">Time</th>
            </tr>
          </template>
          <tr v-for="row in staffLogs" :key="row.id">
            <td>{{ row.personName }} <span class="text-text-muted">({{ row.staffNumber ?? '—' }})</span></td>
            <td>{{ row.direction === 'in' ? 'In' : 'Out' }}</td>
            <td>{{ row.method === 'scan' ? 'Scan' : 'Manual' }}</td>
            <td>{{ fmtDateTime(row.occurredAt) }}</td>
          </tr>
        </VcsTable>
        <VcsEmptyState v-if="staffLogs.length === 0" title="No staff movements yet" />
      </VcsCard>

      <VcsCard>
        <h2 class="text-h5 text-text-primary">Recent student gate log</h2>
        <VcsTable class="mt-3">
          <template #caption>Recent student drop-offs and pick-ups</template>
          <template #header>
            <tr>
              <th scope="col">Student</th>
              <th scope="col">Class</th>
              <th scope="col">Direction</th>
              <th scope="col">Pick-up person</th>
              <th scope="col">Time</th>
            </tr>
          </template>
          <tr v-for="row in studentLogs" :key="row.id">
            <td>{{ row.studentName }} <span class="text-text-muted">({{ row.admissionNumber }})</span></td>
            <td>{{ row.className ?? '—' }}</td>
            <td>{{ row.direction === 'in' ? 'Drop-off' : 'Pick-up' }}</td>
            <td>{{ row.pickupPersonName ?? '—' }}</td>
            <td>{{ fmtDateTime(row.occurredAt) }}</td>
          </tr>
        </VcsTable>
        <VcsEmptyState v-if="studentLogs.length === 0" title="No student movements yet" />
      </VcsCard>

      <VcsCard>
        <h2 class="text-h5 text-text-primary">Gate vs classroom attendance — today</h2>
        <p class="mt-1 text-body-sm text-text-secondary">
          {{ crossCheck?.studentsScannedIn ?? 0 }} students scanned in ·
          {{ crossCheck?.attendanceRecords ?? 0 }} classroom attendance records
        </p>
        <div class="mt-4 grid gap-4 lg:grid-cols-3">
          <div class="rounded-md border border-danger/40 p-3">
            <p class="text-body-sm font-semibold text-danger">
              On campus, marked absent ({{ crossCheck?.onCampusNotInClass.length ?? 0 }})
            </p>
            <ul class="mt-2 space-y-1 text-caption text-text-secondary">
              <li v-for="r in crossCheck?.onCampusNotInClass ?? []" :key="r.studentId">
                {{ r.studentName }} · {{ r.admissionNumber }} · {{ r.className ?? '—' }}
              </li>
            </ul>
          </div>
          <div class="rounded-md border border-warning/40 p-3">
            <p class="text-body-sm font-semibold text-warning">
              In class, never scanned ({{ crossCheck?.inClassNotScanned.length ?? 0 }})
            </p>
            <ul class="mt-2 space-y-1 text-caption text-text-secondary">
              <li v-for="r in crossCheck?.inClassNotScanned ?? []" :key="r.studentId">
                {{ r.studentName }} · {{ r.admissionNumber }} · {{ r.className ?? '—' }}
              </li>
            </ul>
          </div>
          <div class="rounded-md border border-border-default p-3">
            <p class="text-body-sm font-semibold text-text-primary">
              Scanned, not yet marked ({{ crossCheck?.scannedNoAttendance.length ?? 0 }})
            </p>
            <ul class="mt-2 space-y-1 text-caption text-text-secondary">
              <li v-for="r in crossCheck?.scannedNoAttendance ?? []" :key="r.studentId">
                {{ r.studentName }} · {{ r.admissionNumber }} · {{ r.className ?? '—' }}
              </li>
            </ul>
          </div>
        </div>
      </VcsCard>
    </div>

    <!-- Pick-up -->
    <VcsCard v-else-if="tab === 'pickup'">
      <div class="flex flex-wrap items-center justify-between gap-2">
        <h2 class="text-h5 text-text-primary">Authorised pick-up persons</h2>
        <VcsButton v-if="canPickup" @click="openPickupForm">Add person</VcsButton>
      </div>

      <div v-if="canPickup" class="mt-4 rounded-md border border-border-default p-3">
        <p class="text-body-sm font-semibold text-text-primary">Verify a pick-up PIN</p>
        <div class="mt-2 flex flex-wrap items-end gap-2">
          <VcsInput v-model="codeToVerify" label="PIN / access code" placeholder="6-digit code" />
          <VcsButton :loading="verifying" @click="verifyCode">Verify</VcsButton>
        </div>
        <div v-if="verifiedPickup" class="mt-3 flex flex-wrap items-center gap-4 rounded-md bg-success/10 p-3">
          <img
            v-if="verifiedPickup.photoObjectKey"
            :src="securityApi.pickup.photoUrl(verifiedPickup.id)"
            alt="Pick-up person"
            class="h-20 w-20 rounded-md object-cover"
          >
          <div class="text-body-sm">
            <p class="font-semibold text-text-primary">{{ verifiedPickup.name }} ({{ verifiedPickup.relationship }})</p>
            <p class="text-text-secondary">
              Collecting {{ verifiedPickup.studentName }} · {{ verifiedPickup.admissionNumber }}
            </p>
            <p class="text-success">Authorised ✓</p>
          </div>
        </div>
      </div>

      <VcsTable class="mt-3">
        <template #caption>Authorised pick-up persons</template>
        <template #header>
          <tr>
            <th scope="col">Student</th>
            <th scope="col">Person</th>
            <th scope="col">Code</th>
            <th scope="col">Relationship</th>
            <th scope="col">Status</th>
            <th scope="col">Verified by</th>
            <th scope="col">Actions</th>
          </tr>
        </template>
        <tr v-for="p in pickups" :key="p.id">
          <td>{{ p.studentName }} <span class="text-text-muted">({{ p.admissionNumber }})</span></td>
          <td>
            {{ p.name }}
            <span v-if="p.isOneTime" class="text-text-muted"> · one-time</span>
          </td>
          <td class="font-mono">{{ p.accessCode ?? '—' }}</td>
          <td>{{ p.relationship }}</td>
          <td><VcsStatusBadge :status="p.status" /></td>
          <td>{{ p.verifiedByName ?? '—' }}</td>
          <td class="space-x-2 whitespace-nowrap">
            <template v-if="canPickup">
              <VcsButton
                v-if="p.status === 'pending'"
                size="sm"
                @click="reviewPickup(p, 'approved')"
              >
                Approve
              </VcsButton>
              <VcsButton
                v-if="p.status === 'pending'"
                size="sm"
                variant="secondary"
                @click="reviewPickup(p, 'rejected')"
              >
                Reject
              </VcsButton>
              <VcsButton
                v-if="p.status === 'approved'"
                size="sm"
                variant="secondary"
                @click="issueQr(p)"
              >
                QR code
              </VcsButton>
              <VcsButton
                v-if="p.status === 'approved'"
                size="sm"
                variant="danger"
                @click="reviewPickup(p, 'revoked')"
              >
                Revoke
              </VcsButton>
            </template>
          </td>
        </tr>
      </VcsTable>
      <VcsEmptyState v-if="pickups.length === 0" title="No pick-up persons registered" />
    </VcsCard>

    <!-- Visitors -->
    <VcsCard v-else-if="tab === 'visitors'">
      <div class="flex flex-wrap items-center justify-between gap-2">
        <h2 class="text-h5 text-text-primary">Visitor register</h2>
        <div class="flex flex-wrap gap-2">
          <VcsButton v-if="canVisitors" variant="secondary" @click="openPreRegForm">
            Pre-register visitor
          </VcsButton>
          <VcsButton v-if="canVisitors" @click="openVisitorForm">Check in visitor</VcsButton>
        </div>
      </div>

      <!-- Pre-registered visitors expected today / upcoming -->
      <div v-if="canVisitors && preRegistrations.length > 0" class="mt-4">
        <h3 class="text-body-sm font-semibold uppercase tracking-wide text-text-muted">
          Expected visitors
        </h3>
        <VcsTable class="mt-2">
          <template #header>
            <tr>
              <th scope="col">Visitor</th>
              <th scope="col">Host</th>
              <th scope="col">Expected</th>
              <th scope="col">Code</th>
              <th scope="col">Status</th>
              <th scope="col">Actions</th>
            </tr>
          </template>
          <tr v-for="p in preRegistrations" :key="p.id">
            <td>{{ p.visitorName }}<span v-if="p.organization" class="text-text-muted"> · {{ p.organization }}</span></td>
            <td>{{ p.hostName }}</td>
            <td>{{ fmtDateTime(p.expectedAt) }}</td>
            <td class="font-mono">{{ p.referenceCode }}</td>
            <td><VcsStatusBadge :status="p.status" /></td>
            <td class="space-x-2 whitespace-nowrap">
              <template v-if="p.status === 'expected'">
                <VcsButton size="sm" @click="checkInPreRegistration(p)">Check in</VcsButton>
                <VcsButton size="sm" variant="ghost" @click="cancelPreRegistration(p)">
                  Cancel
                </VcsButton>
              </template>
            </td>
          </tr>
        </VcsTable>
      </div>
      <VcsTable class="mt-3">
        <template #caption>Visitors</template>
        <template #header>
          <tr>
            <th scope="col">Visitor</th>
            <th scope="col">Purpose</th>
            <th scope="col">Host</th>
            <th scope="col">Badge</th>
            <th scope="col">Status</th>
            <th scope="col">In / out</th>
            <th scope="col">Actions</th>
          </tr>
        </template>
        <tr v-for="v in visitors" :key="v.id">
          <td>{{ v.visitorName }}<span v-if="v.organization" class="text-text-muted"> · {{ v.organization }}</span></td>
          <td>{{ v.purpose }}</td>
          <td>{{ v.hostName ?? '—' }}</td>
          <td>{{ v.badgeNumber ?? '—' }}</td>
          <td><VcsStatusBadge :status="v.status" /></td>
          <td>{{ fmtDateTime(v.checkInAt) }}<span v-if="v.checkOutAt"> → {{ fmtDateTime(v.checkOutAt) }}</span></td>
          <td>
            <VcsButton
              v-if="canVisitors && v.status === 'on_site'"
              size="sm"
              variant="secondary"
              @click="checkoutVisitor(v)"
            >
              Check out
            </VcsButton>
          </td>
        </tr>
      </VcsTable>
      <VcsEmptyState v-if="visitors.length === 0" title="No visitors logged" />
    </VcsCard>

    <!-- Incidents -->
    <VcsCard v-else-if="tab === 'incidents'">
      <div class="flex flex-wrap items-center justify-between gap-2">
        <h2 class="text-h5 text-text-primary">Incident log</h2>
        <VcsButton @click="openIncidentForm">Report incident</VcsButton>
      </div>
      <VcsTable class="mt-3">
        <template #caption>Incidents</template>
        <template #header>
          <tr>
            <th scope="col">Incident</th>
            <th scope="col">Severity</th>
            <th scope="col">Status</th>
            <th scope="col">Occurred</th>
            <th scope="col">Reported by</th>
            <th scope="col">Actions</th>
          </tr>
        </template>
        <tr v-for="i in incidents" :key="i.id">
          <td>
            {{ i.title }}
            <span v-if="i.escalated" class="text-danger"> · escalated</span>
            <img
              v-if="i.photoObjectKey"
              :src="securityApi.incidents.photoUrl(i.id)"
              alt="Incident photo"
              class="mt-1 h-12 w-12 rounded object-cover"
            >
          </td>
          <td><VcsStatusBadge :status="i.severity" /></td>
          <td><VcsStatusBadge :status="i.status" /></td>
          <td>{{ fmtDateTime(i.occurredAt) }}</td>
          <td>{{ i.reportedByName ?? '—' }}</td>
          <td>
            <VcsButton
              v-if="canIncidents && i.status !== 'resolved'"
              size="sm"
              variant="secondary"
              @click="resolveIncident(i)"
            >
              Resolve
            </VcsButton>
          </td>
        </tr>
      </VcsTable>
      <VcsEmptyState v-if="incidents.length === 0" title="No incidents recorded" />
    </VcsCard>

    <!-- Emergency -->
    <div v-else-if="tab === 'emergency'" class="space-y-4">
      <VcsCard>
        <h2 class="text-h5 text-text-primary">Emergency status</h2>
        <p v-if="!activeEmergency" class="mt-2 text-body-sm text-text-secondary">
          No active emergency.
        </p>
        <div v-else class="mt-2 space-y-2 text-body-sm">
          <p><strong>{{ activeEmergency.type }}</strong> — {{ activeEmergency.message }}</p>
          <p class="text-text-muted">Started {{ fmtDateTime(activeEmergency.startedAt) }}</p>
          <ul class="list-disc pl-5">
            <li v-for="h in activeEmergency.headcounts" :key="h.id">
              {{ h.className ?? h.classId }}: {{ h.presentCount }}/{{ h.expectedCount }} present
            </li>
          </ul>
          <VcsButton v-if="canEmergency" variant="danger" @click="resolveEmergency">
            Resolve emergency
          </VcsButton>
          <VcsButton v-if="canEmergency" variant="secondary" @click="notifyParents">
            Notify all parents
          </VcsButton>
        </div>
      </VcsCard>

      <VcsCard v-if="activeEmergency">
        <h2 class="text-h5 text-text-primary">Confirm a class head-count</h2>
        <div class="mt-3 grid gap-3 sm:grid-cols-3">
          <VcsSelect
            v-model="headcountForm.classId"
            label="Class"
            :options="[{ label: '— Select —', value: '' }, ...classOptions]"
          />
          <VcsInput v-model="headcountForm.expectedCount" label="Expected" type="number" />
          <VcsInput v-model="headcountForm.presentCount" label="Present" type="number" />
        </div>
        <VcsButton class="mt-3" @click="submitHeadcount">Confirm head-count</VcsButton>
      </VcsCard>
    </div>

    <!-- Campus -->
    <div v-else-if="tab === 'campus'" class="space-y-4">
      <p class="text-body-sm text-text-muted">
        Generated {{ fmtDateTime(campus?.generatedAt ?? null) }} ·
        {{ campus?.counts.total ?? 0 }} people on campus
      </p>
      <VcsCard>
        <h2 class="text-h5 text-text-primary">Students ({{ campus?.counts.students ?? 0 }})</h2>
        <ul class="mt-2 divide-y divide-border-default text-body-sm">
          <li v-for="p in campus?.students ?? []" :key="p.id" class="flex justify-between py-2">
            <span>{{ p.name }} <span class="text-text-muted">{{ p.detail }}</span></span>
            <span class="text-text-muted">{{ fmtDateTime(p.since) }}</span>
          </li>
        </ul>
      </VcsCard>
      <VcsCard>
        <h2 class="text-h5 text-text-primary">Staff ({{ campus?.counts.staff ?? 0 }})</h2>
        <ul class="mt-2 divide-y divide-border-default text-body-sm">
          <li v-for="p in campus?.staff ?? []" :key="p.id" class="flex justify-between py-2">
            <span>{{ p.name }} <span class="text-text-muted">{{ p.detail }}</span></span>
            <span class="text-text-muted">{{ fmtDateTime(p.since) }}</span>
          </li>
        </ul>
      </VcsCard>
      <VcsCard>
        <h2 class="text-h5 text-text-primary">Visitors ({{ campus?.counts.visitors ?? 0 }})</h2>
        <ul class="mt-2 divide-y divide-border-default text-body-sm">
          <li v-for="p in campus?.visitors ?? []" :key="p.id" class="flex justify-between py-2">
            <span>{{ p.name }} <span class="text-text-muted">{{ p.detail }}</span></span>
            <span class="text-text-muted">{{ fmtDateTime(p.since) }}</span>
          </li>
        </ul>
      </VcsCard>
    </div>

    <!-- Staff hours reconciliation (§6 / §17) -->
    <div v-else-if="tab === 'hours'" class="space-y-4">
      <VcsCard>
        <div class="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 class="text-h5 text-text-primary">Gate hours &amp; leave reconciliation</h2>
            <p class="mt-1 text-body-sm text-text-secondary">
              {{ hours?.from ?? '—' }} → {{ hours?.to ?? '—' }} · closed in/out
              intervals only. Approved leave is never counted as an absence.
            </p>
          </div>
          <VcsButton variant="secondary" :disabled="loading" @click="loadHours">
            Refresh
          </VcsButton>
        </div>
        <VcsTable class="mt-3">
          <template #header>
            <tr>
              <th scope="col">Person</th>
              <th scope="col">Staff no.</th>
              <th scope="col">Days present</th>
              <th scope="col">Hours worked</th>
              <th scope="col">Late (min)</th>
              <th scope="col">Leave days</th>
              <th scope="col">Unexplained</th>
            </tr>
          </template>
          <tr v-for="row in hours?.rows ?? []" :key="`${row.personType}:${row.personId}`">
            <td>{{ row.personName }}</td>
            <td>{{ row.staffNumber ?? '—' }}</td>
            <td>{{ row.daysPresent }}</td>
            <td>{{ row.hoursWorked }}</td>
            <td>{{ row.lateMinutes }}</td>
            <td>{{ row.approvedLeaveDays }}</td>
            <td :class="row.unexplainedAbsences > 0 ? 'font-semibold text-danger' : ''">
              {{ row.unexplainedAbsences }}
            </td>
          </tr>
        </VcsTable>
        <VcsEmptyState
          v-if="!hours || hours.rows.length === 0"
          title="No gate activity"
          description="Staff gate scans in this period will appear here."
        />
      </VcsCard>
    </div>

    <!-- Modals -->
    <VcsModal :open="pickupFormOpen" title="Add pick-up person" @close="pickupFormOpen = false">
      <form class="space-y-3" @submit.prevent="submitPickup">
        <VcsSelect
          v-model="pickupForm.studentId"
          label="Student"
          :options="[{ label: '— Select —', value: '' }, ...studentOptions]"
        />
        <VcsInput v-model="pickupForm.name" label="Full name" />
        <VcsInput v-model="pickupForm.relationship" label="Relationship" placeholder="Mother, uncle, driver…" />
        <VcsInput v-model="pickupForm.phone" label="Phone" type="tel" />
        <label class="flex items-center gap-2 text-body-sm">
          <input v-model="pickupForm.isOneTime" type="checkbox">
          One-time authorisation
        </label>
        <label class="block text-body-sm">
          <span class="text-text-secondary">Photo (optional)</span>
          <input type="file" accept="image/*" class="mt-1 block w-full text-body-sm" @change="onPickupPhoto">
        </label>
        <div class="flex justify-end gap-2 pt-2">
          <VcsButton type="button" variant="secondary" @click="pickupFormOpen = false">Cancel</VcsButton>
          <VcsButton type="submit" :loading="loading">Save</VcsButton>
        </div>
      </form>
    </VcsModal>

    <VcsModal :open="visitorFormOpen" title="Check in visitor" @close="visitorFormOpen = false">
      <form class="space-y-3" @submit.prevent="submitVisitor">
        <VcsInput v-model="visitorForm.visitorName" label="Visitor name" />
        <VcsInput v-model="visitorForm.phone" label="Phone" type="tel" />
        <VcsInput v-model="visitorForm.organization" label="Organisation" />
        <VcsInput v-model="visitorForm.purpose" label="Purpose of visit" />
        <VcsInput v-model="visitorForm.hostName" label="Host" />
        <VcsInput v-model="visitorForm.badgeNumber" label="Badge number" />
        <div class="flex justify-end gap-2 pt-2">
          <VcsButton type="button" variant="secondary" @click="visitorFormOpen = false">Cancel</VcsButton>
          <VcsButton type="submit" :loading="loading">Check in</VcsButton>
        </div>
      </form>
    </VcsModal>

    <VcsModal
      :open="preRegFormOpen"
      title="Pre-register visitor"
      @close="preRegFormOpen = false"
    >
      <form class="space-y-3" @submit.prevent="submitPreRegistration">
        <VcsInput v-model="preRegForm.visitorName" label="Visitor name" />
        <VcsInput v-model="preRegForm.phone" label="Phone" type="tel" />
        <VcsInput v-model="preRegForm.organization" label="Organisation" />
        <VcsInput v-model="preRegForm.purpose" label="Purpose of visit" />
        <VcsInput v-model="preRegForm.hostName" label="Host" />
        <VcsInput v-model="preRegForm.expectedAt" label="Expected at" type="datetime-local" />
        <div class="flex justify-end gap-2 pt-2">
          <VcsButton type="button" variant="secondary" @click="preRegFormOpen = false">Cancel</VcsButton>
          <VcsButton type="submit" :loading="loading">Pre-register</VcsButton>
        </div>
      </form>
    </VcsModal>

    <VcsModal :open="qrOpen" title="Pick-up QR credential" @close="qrOpen = false">
      <div v-if="qrCredential" class="space-y-3 text-center">
        <p class="text-body-sm text-text-secondary">
          {{ qrCredential.personName }} collecting {{ qrCredential.studentName }}
        </p>
        <img
          :src="qrCredential.qrDataUrl"
          alt="Pick-up QR code"
          class="mx-auto h-64 w-64"
        >
        <p class="break-all font-mono text-caption text-text-muted">
          {{ qrCredential.token }}
        </p>
        <p v-if="qrCredential.expiresAt" class="text-caption text-text-muted">
          Expires {{ fmtDateTime(qrCredential.expiresAt) }}
        </p>
      </div>
    </VcsModal>

    <VcsModal :open="incidentFormOpen" title="Report incident" @close="incidentFormOpen = false">
      <form class="space-y-3" @submit.prevent="submitIncident">
        <VcsInput v-model="incidentForm.title" label="Title" />
        <label class="block text-body-sm">
          <span class="text-text-secondary">Description</span>
          <textarea
            v-model="incidentForm.description"
            rows="4"
            class="mt-1 w-full rounded-md border border-border-default bg-surface px-3 py-2 text-body-sm"
          />
        </label>
        <VcsSelect
          v-model="incidentForm.severity"
          label="Severity"
          :options="[
            { label: 'Low', value: 'low' },
            { label: 'Medium', value: 'medium' },
            { label: 'High', value: 'high' },
            { label: 'Critical', value: 'critical' },
          ]"
        />
        <VcsInput v-model="incidentForm.location" label="Location" />
        <label class="flex items-center gap-2 text-body-sm">
          <input v-model="incidentForm.escalated" type="checkbox">
          Escalate to admin
        </label>
        <label class="block text-body-sm">
          <span class="text-text-secondary">Photo (optional)</span>
          <input type="file" accept="image/*" class="mt-1 block w-full text-body-sm" @change="onIncidentPhoto">
        </label>
        <div class="flex justify-end gap-2 pt-2">
          <VcsButton type="button" variant="secondary" @click="incidentFormOpen = false">Cancel</VcsButton>
          <VcsButton type="submit" :loading="loading">Save incident</VcsButton>
        </div>
      </form>
    </VcsModal>

    <VcsModal :open="emergencyFormOpen" title="Trigger emergency" @close="emergencyFormOpen = false">
      <form class="space-y-3" @submit.prevent="triggerEmergency">
        <p class="rounded-md bg-danger/10 p-3 text-body-sm text-danger">
          This alerts the campus. Security sees the live on-campus list and teachers confirm head-counts.
        </p>
        <VcsSelect
          v-model="emergencyForm.type"
          label="Type"
          :options="[
            { label: 'Fire', value: 'fire' },
            { label: 'Lockdown', value: 'lockdown' },
            { label: 'Medical', value: 'medical' },
            { label: 'Other', value: 'other' },
          ]"
        />
        <label class="block text-body-sm">
          <span class="text-text-secondary">Message</span>
          <textarea
            v-model="emergencyForm.message"
            rows="3"
            class="mt-1 w-full rounded-md border border-border-default bg-surface px-3 py-2 text-body-sm"
          />
        </label>
        <div class="flex justify-end gap-2 pt-2">
          <VcsButton type="button" variant="secondary" @click="emergencyFormOpen = false">Cancel</VcsButton>
          <VcsButton type="submit" variant="danger" :loading="loading">Trigger</VcsButton>
        </div>
      </form>
    </VcsModal>
  </div>
</template>
