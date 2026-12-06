<script setup lang="ts">
import { useAuthStore } from '~/stores/auth'
import { reportsApi, financeReportsApi, downloadCsv, downloadAuditCertificate } from '~/services/reports'
import { academicsApi } from '~/services/academics'
import { formatApiError } from '~/utils/errors'
import { formatMoney } from '~/shared/utils/money'
import type {
  AcademicSession,
  AdmissionsPipelineReport,
  AttendanceReportClassRow,
  EnrollmentReportRow,
  FinanceByClassReport,
  FinanceByTermReport,
  FinanceFeePurposeReport,
  OverviewReport,
  SchoolClass,
  Term,
} from '~/shared/types'

definePageMeta({ layout: 'staff', permissions: ['reports.view'] })

const auth = useAuthStore()
const canExport = computed(() => auth.can('reports.export'))
const canViewAuditLogs = computed(() => auth.can('audit_logs.view'))
const canDownloadAuditCertificate = computed(
  () => canExport.value && canViewAuditLogs.value,
)
// School-wide finance aggregates are staff-only (parents hold
// invoices.view for their own children but are rejected server-side).
const canViewFinanceReports = computed(
  () =>
    auth.can('finance.export') ||
    auth.can('invoices.create') ||
    auth.can('fees.manage_structure') ||
    auth.can('payments.record'),
)
const canExportFinance = computed(() => auth.can('finance.export'))

const loading = ref(false)
const loadError = ref<string | null>(null)
const overview = ref<OverviewReport | null>(null)

const attendance = ref<AttendanceReportClassRow[]>([])
const enrollments = ref<EnrollmentReportRow[]>([])
const admissions = ref<AdmissionsPipelineReport | null>(null)

// --- Expanded financial reports (Phase 14D) --------------------------------
const financeLoading = ref(false)
const financeError = ref<string | null>(null)
const feePurposeReport = ref<FinanceFeePurposeReport | null>(null)
const byClassReport = ref<FinanceByClassReport | null>(null)
const byTermReport = ref<FinanceByTermReport | null>(null)
const sessions = ref<AcademicSession[]>([])
const terms = ref<Term[]>([])
const classes = ref<SchoolClass[]>([])
const financeFilters = reactive({
  sessionId: '',
  termId: '',
  classId: '',
})

async function loadFinanceLookups() {
  const [sessionPage, classPage] = await Promise.all([
    academicsApi.listSessions({ perPage: 100 }),
    academicsApi.listClasses({ perPage: 100 }),
  ])
  sessions.value = sessionPage.data
  classes.value = classPage.data
}

async function loadTermsForSession(sessionId: string) {
  if (!sessionId) {
    terms.value = []
    return
  }
  const page = await academicsApi.listTerms({ sessionId, perPage: 50 })
  terms.value = page.data
}

async function loadFinanceReports() {
  if (!canViewFinanceReports.value) return
  financeLoading.value = true
  financeError.value = null
  try {
    const f = financeFilters
    const [purpose, byClass, byTerm] = await Promise.all([
      financeReportsApi.feePurposes({
        sessionId: f.sessionId || undefined,
        termId: f.termId || undefined,
        classId: f.classId || undefined,
      }),
      financeReportsApi.byClass({
        sessionId: f.sessionId || undefined,
        termId: f.termId || undefined,
      }),
      financeReportsApi.byTerm({
        sessionId: f.sessionId || undefined,
        classId: f.classId || undefined,
      }),
    ])
    feePurposeReport.value = purpose.data
    byClassReport.value = byClass.data
    byTermReport.value = byTerm.data
  } catch (e) {
    financeError.value = formatApiError(e)
  } finally {
    financeLoading.value = false
  }
}

function financeParams() {
  return {
    sessionId: financeFilters.sessionId || undefined,
    termId: financeFilters.termId || undefined,
    classId: financeFilters.classId || undefined,
  }
}

async function exportFinance(path: string, fileBase: string, format: 'csv' | 'xlsx') {
  try {
    await downloadCsv(path, `${fileBase}.${format}`, financeParams(), format)
  } catch (e) {
    financeError.value = e instanceof Error ? e.message : 'Export failed.'
  }
}

watch(
  () => financeFilters.sessionId,
  async (sessionId) => {
    financeFilters.termId = ''
    await loadTermsForSession(sessionId)
    await loadFinanceReports()
  },
)
watch(
  () => [financeFilters.termId, financeFilters.classId],
  () => {
    void loadFinanceReports()
  },
)

async function loadOverview() {
  loading.value = true
  loadError.value = null
  try {
    const [ov, att, enr, adm] = await Promise.all([
      reportsApi.overview(),
      reportsApi.attendance(),
      reportsApi.enrollments(),
      auth.can('admissions.view')
        ? reportsApi.admissions()
        : Promise.resolve(null),
    ])
    overview.value = ov
    attendance.value = att.data
    enrollments.value = enr.data
    admissions.value = adm
  } catch (e) {
    loadError.value = formatApiError(e)
  } finally {
    loading.value = false
  }
}

async function exportAttendance() {
  try {
    await downloadCsv('/reports/attendance', 'attendance-report.csv')
  } catch (e) {
    loadError.value = e instanceof Error ? e.message : 'Export failed.'
  }
}

async function exportEnrollments() {
  try {
    await downloadCsv('/reports/enrollments', 'enrollment-report.csv')
  } catch (e) {
    loadError.value = e instanceof Error ? e.message : 'Export failed.'
  }
}

async function exportStudents() {
  try {
    await downloadCsv('/students', 'students.csv')
  } catch (e) {
    loadError.value = e instanceof Error ? e.message : 'Export failed.'
  }
}

async function exportAdmissionsPipeline() {
  try {
    await downloadCsv('/reports/admissions', 'admissions-pipeline.csv')
  } catch (e) {
    loadError.value = e instanceof Error ? e.message : 'Export failed.'
  }
}

async function downloadAuditCert() {
  try {
    const stamp = new Date().toISOString().slice(0, 10)
    await downloadAuditCertificate(`audit-certificate-${stamp}.pdf`)
  } catch (e) {
    loadError.value = e instanceof Error ? e.message : 'Export failed.'
  }
}

function stageLabel(status: string): string {
  return status
    .split('_')
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
    .join(' ')
}

onMounted(() => {
  void loadOverview()
  if (canViewFinanceReports.value) {
    void loadFinanceLookups()
    void loadFinanceReports()
  }
})
</script>

<template>
  <div class="space-y-6">
    <VcsPageHeader
      title="Reports"
      description="School-wide operational reports and CSV exports."
    >
      <template #actions>
        <VcsButton
          v-if="canDownloadAuditCertificate"
          size="sm"
          @click="downloadAuditCert"
        >
          Audit certificate (PDF)
        </VcsButton>
      </template>
    </VcsPageHeader>

    <p
      v-if="loadError"
      class="rounded-md bg-danger/10 p-3 text-body-sm text-danger"
    >
      {{ loadError }}
    </p>

    <!-- School overview -->
    <VcsCard v-if="overview" title="School overview">
      <div class="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-4">
        <VcsStatCard
          label="Students"
          :value="overview.studentsTotal"
          :hint="`${overview.studentsActive} active · ${overview.studentsArchived} archived`"
        />
        <VcsStatCard label="Teachers" :value="overview.teachers" />
        <VcsStatCard label="Parents" :value="overview.parents" />
        <VcsStatCard label="Staff" :value="overview.staff" />
        <VcsStatCard label="Classes" :value="overview.classes" />
        <VcsStatCard label="Sections" :value="overview.sections" />
        <VcsStatCard label="Subjects" :value="overview.subjects" />
        <VcsStatCard
          label="Events"
          :value="overview.eventsUpcoming + overview.eventsPast"
          :hint="`${overview.eventsUpcoming} upcoming`"
        />
      </div>

      <div class="mt-6 grid grid-cols-1 gap-6 lg:grid-cols-2">
        <div>
          <p class="mb-2 text-xs font-semibold uppercase tracking-wide text-text-muted">
            Enrollments by status
          </p>
          <dl class="grid grid-cols-2 gap-2 text-body-sm sm:grid-cols-3">
            <div
              v-for="n in ['active', 'completed', 'promoted', 'repeated', 'withdrawn']"
              :key="n"
            >
              <dt class="text-caption uppercase text-text-muted">{{ n }}</dt>
              <dd class="font-medium text-text-primary">
                {{ overview.enrollmentsByStatus[n as keyof typeof overview.enrollmentsByStatus] }}
              </dd>
            </div>
          </dl>
        </div>
        <div>
          <p class="mb-2 text-xs font-semibold uppercase tracking-wide text-text-muted">
            Announcements by status
          </p>
          <dl class="grid grid-cols-2 gap-2 text-body-sm sm:grid-cols-4">
            <div
              v-for="n in ['draft', 'scheduled', 'published', 'archived']"
              :key="n"
            >
              <dt class="text-caption uppercase text-text-muted">{{ n }}</dt>
              <dd class="font-medium text-text-primary">
                {{ overview.announcementsByStatus[n as keyof typeof overview.announcementsByStatus] }}
              </dd>
            </div>
          </dl>
        </div>
      </div>
    </VcsCard>

    <!-- Expanded financial reports (Phase 14D) -->
    <section v-if="canViewFinanceReports" class="space-y-4">
      <div>
        <h2 class="text-h5 text-text-primary">Financial reports</h2>
        <p class="mt-1 text-body-sm text-text-secondary">
          Billed, collected and outstanding by fee purpose, class and term
          (issued / partially paid / paid invoices).
        </p>
      </div>

      <VcsCard>
        <div class="grid grid-cols-1 gap-3 sm:grid-cols-3">
          <label class="block">
            <span class="text-label font-semibold uppercase tracking-wide text-text-muted">
              Session
            </span>
            <select
              v-model="financeFilters.sessionId"
              class="mt-1.5 h-11 w-full rounded-md border border-border-strong bg-surface px-3.5 text-body font-normal text-text-primary focus:border-brand-primary focus:outline-none focus:ring-2 focus:ring-brand-primary/25"
            >
              <option value="">All sessions</option>
              <option v-for="s in sessions" :key="s.id" :value="s.id">{{ s.name }}</option>
            </select>
          </label>
          <label class="block">
            <span class="text-label font-semibold uppercase tracking-wide text-text-muted">
              Term
            </span>
            <select
              v-model="financeFilters.termId"
              :disabled="!financeFilters.sessionId"
              class="mt-1.5 h-11 w-full rounded-md border border-border-strong bg-surface px-3.5 text-body font-normal text-text-primary focus:border-brand-primary focus:outline-none focus:ring-2 focus:ring-brand-primary/25 disabled:bg-surface-muted disabled:text-text-muted"
            >
              <option value="">All terms</option>
              <option v-for="t in terms" :key="t.id" :value="t.id">{{ t.name }}</option>
            </select>
          </label>
          <label class="block">
            <span class="text-label font-semibold uppercase tracking-wide text-text-muted">
              Class
            </span>
            <select
              v-model="financeFilters.classId"
              class="mt-1.5 h-11 w-full rounded-md border border-border-strong bg-surface px-3.5 text-body font-normal text-text-primary focus:border-brand-primary focus:outline-none focus:ring-2 focus:ring-brand-primary/25"
            >
              <option value="">All classes</option>
              <option v-for="c in classes" :key="c.id" :value="c.id">{{ c.name }}</option>
            </select>
          </label>
        </div>
        <p class="mt-2 text-caption text-text-muted">
          Term applies to fee-purpose and class breakdowns; class applies to fee-purpose and term breakdowns.
        </p>
      </VcsCard>

      <p
        v-if="financeError"
        class="rounded-md bg-danger/10 p-3 text-body-sm text-danger"
      >
        {{ financeError }}
      </p>

      <!-- By fee purpose -->
      <VcsCard title="By fee purpose">
        <template #actions>
          <template v-if="canExportFinance">
            <VcsButton
              size="sm"
              variant="secondary"
              @click="exportFinance('/reports/finance/fee-purposes', 'finance-by-fee-purpose', 'csv')"
            >
              CSV
            </VcsButton>
            <VcsButton
              size="sm"
              variant="secondary"
              @click="exportFinance('/reports/finance/fee-purposes', 'finance-by-fee-purpose', 'xlsx')"
            >
              XLSX
            </VcsButton>
          </template>
        </template>
        <p class="mb-4 text-body-sm text-text-muted">
          Collected/outstanding are allocated from invoice payments in proportion to each line's share.
        </p>
        <VcsCard v-if="financeLoading" flush>
          <div class="p-6">
            <VcsLoadingState variant="rows" :count="3" label="Loading financial reports" />
          </div>
        </VcsCard>
        <VcsCard
          v-else-if="!feePurposeReport || feePurposeReport.data.length === 0"
          flush
        >
          <VcsEmptyState title="No invoices in scope." />
        </VcsCard>
        <VcsTable v-else>
          <template #header>
            <tr>
              <th scope="col">Fee purpose</th>
              <th scope="col" class="text-right">Lines</th>
              <th scope="col" class="text-right">Invoices</th>
              <th scope="col" class="text-right">Billed</th>
              <th scope="col" class="text-right">Collected</th>
              <th scope="col" class="text-right">Outstanding</th>
            </tr>
          </template>
          <tr v-for="r in feePurposeReport.data" :key="r.purpose">
            <td class="text-text-primary">{{ r.purpose }}</td>
            <td class="text-right text-text-secondary">{{ r.lineCount }}</td>
            <td class="text-right text-text-secondary">{{ r.invoiceCount }}</td>
            <td class="text-right text-text-primary">{{ formatMoney(r.billed) }}</td>
            <td class="text-right text-success">{{ formatMoney(r.collected) }}</td>
            <td class="text-right text-danger">{{ formatMoney(r.outstanding) }}</td>
          </tr>
          <tr class="bg-surface-subtle font-medium">
            <td class="text-text-primary">Total</td>
            <td></td>
            <td class="text-right text-text-primary">{{ feePurposeReport.totals.invoiceCount }}</td>
            <td class="text-right text-text-primary">{{ formatMoney(feePurposeReport.totals.billed) }}</td>
            <td class="text-right text-success">{{ formatMoney(feePurposeReport.totals.collected) }}</td>
            <td class="text-right text-danger">{{ formatMoney(feePurposeReport.totals.outstanding) }}</td>
          </tr>
        </VcsTable>
      </VcsCard>

      <!-- By class -->
      <VcsCard title="By class (active enrollment)">
        <template #actions>
          <template v-if="canExportFinance">
            <VcsButton
              size="sm"
              variant="secondary"
              @click="exportFinance('/reports/finance/by-class', 'finance-by-class', 'csv')"
            >
              CSV
            </VcsButton>
            <VcsButton
              size="sm"
              variant="secondary"
              @click="exportFinance('/reports/finance/by-class', 'finance-by-class', 'xlsx')"
            >
              XLSX
            </VcsButton>
          </template>
        </template>
        <VcsCard v-if="financeLoading" flush>
          <div class="p-6">
            <VcsLoadingState variant="rows" :count="3" label="Loading financial reports" />
          </div>
        </VcsCard>
        <VcsCard
          v-else-if="!byClassReport || byClassReport.data.length === 0"
          flush
        >
          <VcsEmptyState title="No invoices in scope." />
        </VcsCard>
        <VcsTable v-else>
          <template #header>
            <tr>
              <th scope="col">Class</th>
              <th scope="col" class="text-right">Invoices</th>
              <th scope="col" class="text-right">Students</th>
              <th scope="col" class="text-right">Billed</th>
              <th scope="col" class="text-right">Collected</th>
              <th scope="col" class="text-right">Outstanding</th>
            </tr>
          </template>
          <tr v-for="r in byClassReport.data" :key="r.classId ?? 'unassigned'">
            <td class="text-text-primary">{{ r.className }}</td>
            <td class="text-right text-text-secondary">{{ r.invoiceCount }}</td>
            <td class="text-right text-text-secondary">{{ r.studentCount }}</td>
            <td class="text-right text-text-primary">{{ formatMoney(r.billed) }}</td>
            <td class="text-right text-success">{{ formatMoney(r.collected) }}</td>
            <td class="text-right text-danger">{{ formatMoney(r.outstanding) }}</td>
          </tr>
          <tr class="bg-surface-subtle font-medium">
            <td class="text-text-primary">Total</td>
            <td class="text-right text-text-primary">{{ byClassReport.totals.invoiceCount }}</td>
            <td></td>
            <td class="text-right text-text-primary">{{ formatMoney(byClassReport.totals.billed) }}</td>
            <td class="text-right text-success">{{ formatMoney(byClassReport.totals.collected) }}</td>
            <td class="text-right text-danger">{{ formatMoney(byClassReport.totals.outstanding) }}</td>
          </tr>
        </VcsTable>
      </VcsCard>

      <!-- By term -->
      <VcsCard title="By term">
        <template #actions>
          <template v-if="canExportFinance">
            <VcsButton
              size="sm"
              variant="secondary"
              @click="exportFinance('/reports/finance/by-term', 'finance-by-term', 'csv')"
            >
              CSV
            </VcsButton>
            <VcsButton
              size="sm"
              variant="secondary"
              @click="exportFinance('/reports/finance/by-term', 'finance-by-term', 'xlsx')"
            >
              XLSX
            </VcsButton>
          </template>
        </template>
        <VcsCard v-if="financeLoading" flush>
          <div class="p-6">
            <VcsLoadingState variant="rows" :count="3" label="Loading financial reports" />
          </div>
        </VcsCard>
        <VcsCard
          v-else-if="!byTermReport || byTermReport.data.length === 0"
          flush
        >
          <VcsEmptyState title="No invoices in scope." />
        </VcsCard>
        <VcsTable v-else>
          <template #header>
            <tr>
              <th scope="col">Term</th>
              <th scope="col" class="text-right">Invoices</th>
              <th scope="col" class="text-right">Students</th>
              <th scope="col" class="text-right">Billed</th>
              <th scope="col" class="text-right">Collected</th>
              <th scope="col" class="text-right">Outstanding</th>
            </tr>
          </template>
          <tr v-for="r in byTermReport.data" :key="r.termId ?? 'unassigned'">
            <td class="text-text-primary">{{ r.termName }}</td>
            <td class="text-right text-text-secondary">{{ r.invoiceCount }}</td>
            <td class="text-right text-text-secondary">{{ r.studentCount }}</td>
            <td class="text-right text-text-primary">{{ formatMoney(r.billed) }}</td>
            <td class="text-right text-success">{{ formatMoney(r.collected) }}</td>
            <td class="text-right text-danger">{{ formatMoney(r.outstanding) }}</td>
          </tr>
          <tr class="bg-surface-subtle font-medium">
            <td class="text-text-primary">Total</td>
            <td class="text-right text-text-primary">{{ byTermReport.totals.invoiceCount }}</td>
            <td></td>
            <td class="text-right text-text-primary">{{ formatMoney(byTermReport.totals.billed) }}</td>
            <td class="text-right text-success">{{ formatMoney(byTermReport.totals.collected) }}</td>
            <td class="text-right text-danger">{{ formatMoney(byTermReport.totals.outstanding) }}</td>
          </tr>
        </VcsTable>
      </VcsCard>
    </section>

    <!-- CSV exports -->
    <VcsCard title="Exports">
      <div class="flex flex-wrap gap-2">
        <VcsButton
          v-if="canExport"
          size="sm"
          variant="secondary"
          @click="exportAttendance"
        >
          Attendance CSV
        </VcsButton>
        <VcsButton
          v-if="canExport"
          size="sm"
          variant="secondary"
          @click="exportEnrollments"
        >
          Enrollments CSV
        </VcsButton>
        <VcsButton
          v-if="canExport"
          size="sm"
          variant="secondary"
          @click="exportStudents"
        >
          Student directory CSV
        </VcsButton>
        <VcsButton
          v-if="canExport && admissions"
          size="sm"
          variant="secondary"
          @click="exportAdmissionsPipeline"
        >
          Admissions pipeline CSV
        </VcsButton>
        <VcsButton
          v-if="auth.can('audit_logs.view')"
          size="sm"
          variant="secondary"
          to="/audit-logs"
        >
          Open audit logs →
        </VcsButton>
      </div>
      <p v-if="!canExport" class="mt-3 text-caption text-text-muted">
        CSV export requires the <code class="font-mono">reports.export</code> permission.
      </p>
    </VcsCard>

    <!-- Admissions pipeline -->
    <VcsCard v-if="admissions" title="Admissions pipeline">
      <p class="mb-4 text-body-sm text-text-muted">
        {{ admissions.total }} application{{ admissions.total === 1 ? '' : 's' }} across all stages
      </p>
      <VcsCard v-if="admissions.data.length === 0" flush>
        <VcsEmptyState title="No admissions data in scope." />
      </VcsCard>
      <VcsTable v-else>
        <template #header>
          <tr>
            <th scope="col">Stage</th>
            <th scope="col" class="text-right">Count</th>
            <th scope="col" class="text-right">Share (%)</th>
          </tr>
        </template>
        <tr v-for="row in admissions.data" :key="row.status">
          <td class="text-text-primary">{{ stageLabel(row.status) }}</td>
          <td class="text-right text-text-primary">{{ row.count }}</td>
          <td class="text-right text-text-secondary">
            {{ admissions.total > 0 ? ((row.count / admissions.total) * 100).toFixed(1) : '0.0' }}
          </td>
        </tr>
        <tr class="bg-surface-subtle font-medium">
          <td class="text-text-primary">Total</td>
          <td class="text-right text-text-primary">{{ admissions.total }}</td>
          <td class="text-right text-text-secondary">100.0</td>
        </tr>
      </VcsTable>
    </VcsCard>

    <!-- Attendance per class -->
    <VcsCard title="Attendance by class">
      <VcsCard v-if="attendance.length === 0" flush>
        <VcsEmptyState title="No attendance records in scope." />
      </VcsCard>
      <VcsTable v-else>
        <template #header>
          <tr>
            <th scope="col">Class</th>
            <th scope="col" class="text-right">Present</th>
            <th scope="col" class="text-right">Absent</th>
            <th scope="col" class="text-right">Late</th>
            <th scope="col" class="text-right">Excused</th>
            <th scope="col" class="text-right">Total</th>
            <th scope="col" class="text-right">Rate (%)</th>
          </tr>
        </template>
        <tr v-for="r in attendance" :key="r.classId">
          <td class="text-text-primary">{{ r.className }}</td>
          <td class="text-right text-success">{{ r.present }}</td>
          <td class="text-right text-danger">{{ r.absent }}</td>
          <td class="text-right text-warning">{{ r.late }}</td>
          <td class="text-right text-text-secondary">{{ r.excused }}</td>
          <td class="text-right text-text-primary">{{ r.total }}</td>
          <td class="text-right font-medium text-text-primary">{{ r.rate }}</td>
        </tr>
      </VcsTable>
    </VcsCard>

    <!-- Enrollments per class x status -->
    <VcsCard title="Enrollments by class × status">
      <VcsCard v-if="enrollments.length === 0" flush>
        <VcsEmptyState title="No enrollments in scope." />
      </VcsCard>
      <VcsTable v-else>
        <template #header>
          <tr>
            <th scope="col">Class</th>
            <th scope="col">Status</th>
            <th scope="col" class="text-right">Count</th>
          </tr>
        </template>
        <tr v-for="r in enrollments" :key="`${r.classId}-${r.status}`">
          <td class="text-text-primary">{{ r.className }}</td>
          <td class="font-mono text-caption text-text-secondary">{{ r.status }}</td>
          <td class="text-right text-text-primary">{{ r.count }}</td>
        </tr>
      </VcsTable>
    </VcsCard>
  </div>
</template>
